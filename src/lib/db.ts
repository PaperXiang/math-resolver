import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type {
  CreateProblemInput,
  ProblemRecord,
  ProblemSummary,
  UpdateProblemInput,
} from "@/types/problem";
import type { WorkflowResult } from "@/types/workflow";
import { summarizeProblem } from "@/lib/title";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "geomind.db");

let dbInstance: Database.Database | null = null;

function getDb(): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS problems (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      title TEXT,
      image_url TEXT,
      question_text TEXT,
      user_hint TEXT,
      status TEXT,
      valid INTEGER,
      solid_type TEXT,
      problem_latex TEXT,
      result_json TEXT NOT NULL,
      starred INTEGER NOT NULL DEFAULT 0,
      tags TEXT,
      note TEXT,
      embedding BLOB
    );
    CREATE INDEX IF NOT EXISTS idx_problems_created_at ON problems (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_problems_starred ON problems (starred);
  `);

  dbInstance = db;
  return db;
}

type ProblemRow = {
  id: string;
  created_at: string;
  title: string | null;
  image_url: string | null;
  question_text: string | null;
  user_hint: string | null;
  status: string | null;
  valid: number | null;
  solid_type: string | null;
  problem_latex: string | null;
  result_json: string;
  starred: number;
  tags: string | null;
  note: string | null;
};

function parseTags(tags: string | null): string[] | null {
  if (!tags) {
    return null;
  }
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed.filter((t) => typeof t === "string") : null;
  } catch {
    return null;
  }
}

function rowToSummary(row: ProblemRow): ProblemSummary {
  return {
    id: row.id,
    created_at: row.created_at,
    title: row.title,
    image_url: row.image_url,
    status: row.status,
    valid: row.valid,
    solid_type: row.solid_type,
    starred: row.starred,
    tags: parseTags(row.tags),
    note: row.note,
  };
}

function rowToRecord(row: ProblemRow): ProblemRecord {
  let result: WorkflowResult;
  try {
    result = JSON.parse(row.result_json) as WorkflowResult;
  } catch {
    result = {
      status: "error",
      message: "保存的结果 JSON 解析失败",
    };
  }

  return {
    ...rowToSummary(row),
    question_text: row.question_text,
    user_hint: row.user_hint,
    problem_latex: row.problem_latex,
    result,
  };
}

/** 从 WorkflowResult 推导列表元数据 */
function deriveMeta(result: WorkflowResult) {
  const problemLatex = result.constraints_summary?.problem_latex ?? null;
  const solidType = result.constraints_summary?.solid?.type ?? null;

  // 概括标题（中文），避免把裸 LaTeX 题干存成标题
  const title = summarizeProblem(result).title || "未命名题目";

  const valid =
    result.validation?.valid === true
      ? 1
      : result.validation?.valid === false
        ? 0
        : null;

  return {
    title,
    problem_latex: problemLatex,
    solid_type: solidType,
    status: result.status ?? null,
    valid,
  };
}

export function createProblem(input: CreateProblemInput): ProblemSummary {
  const db = getDb();
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const meta = deriveMeta(input.result);

  db.prepare(
    `INSERT INTO problems
      (id, created_at, title, image_url, question_text, user_hint,
       status, valid, solid_type, problem_latex, result_json, starred, tags, note)
     VALUES
      (@id, @created_at, @title, @image_url, @question_text, @user_hint,
       @status, @valid, @solid_type, @problem_latex, @result_json, 0, NULL, NULL)`,
  ).run({
    id,
    created_at: createdAt,
    title: meta.title,
    image_url: input.image_url ?? null,
    question_text: input.question_text ?? null,
    user_hint: input.user_hint ?? null,
    status: meta.status,
    valid: meta.valid,
    solid_type: meta.solid_type,
    problem_latex: meta.problem_latex,
    result_json: JSON.stringify(input.result),
  });

  return {
    id,
    created_at: createdAt,
    title: meta.title,
    image_url: input.image_url ?? null,
    status: meta.status,
    valid: meta.valid,
    solid_type: meta.solid_type,
    starred: 0,
    tags: null,
    note: null,
  };
}

const SUMMARY_COLUMNS =
  "id, created_at, title, image_url, status, valid, solid_type, starred, tags, note";

export function listProblems(filter?: {
  starred?: boolean;
  q?: string;
}): ProblemSummary[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Record<string, unknown> = {};

  if (filter?.starred) {
    conditions.push("starred = 1");
  }
  if (filter?.q && filter.q.trim()) {
    conditions.push("(title LIKE @q OR problem_latex LIKE @q OR note LIKE @q)");
    params.q = `%${filter.q.trim()}%`;
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM problems ${where} ORDER BY created_at DESC`,
    )
    .all(params) as ProblemRow[];

  return rows.map(rowToSummary);
}

export function getProblem(id: string): ProblemRecord | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM problems WHERE id = ?").get(id) as
    | ProblemRow
    | undefined;
  return row ? rowToRecord(row) : null;
}

export function deleteProblem(id: string): boolean {
  const db = getDb();
  const info = db.prepare("DELETE FROM problems WHERE id = ?").run(id);
  return info.changes > 0;
}

export function updateProblem(
  id: string,
  patch: UpdateProblemInput,
): ProblemSummary | null {
  const db = getDb();
  const sets: string[] = [];
  const params: Record<string, unknown> = { id };

  if (patch.starred !== undefined) {
    sets.push("starred = @starred");
    params.starred = patch.starred ? 1 : 0;
  }
  if (patch.tags !== undefined) {
    sets.push("tags = @tags");
    params.tags = patch.tags.length ? JSON.stringify(patch.tags) : null;
  }
  if (patch.note !== undefined) {
    sets.push("note = @note");
    params.note = patch.note;
  }

  if (sets.length) {
    db.prepare(`UPDATE problems SET ${sets.join(", ")} WHERE id = @id`).run(params);
  }

  const row = db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM problems WHERE id = ?`)
    .get(id) as ProblemRow | undefined;
  return row ? rowToSummary(row) : null;
}
