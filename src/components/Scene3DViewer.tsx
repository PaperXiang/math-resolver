"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  ConditionBinding,
  CoordinateSystem,
  ScenePayload,
  ScenePoint,
  ValidationPayload,
} from "@/types/workflow";

type HighlightAnnotation = {
  /** 标注种类：角度 / 长度 / 垂直 / 区域 / 线面角 / 线面距离 */
  kind:
    | "angle"
    | "length"
    | "perpendicular"
    | "region"
    | "line_plane_angle"
    | "line_plane_distance";
  /** 显示文本（如 "60°"、"2√3"），缺省时按几何坐标实测计算 */
  valueText?: string;
};

type Scene3DViewerProps = {
  scene?: ScenePayload;
  status?: string;
  validation?: ValidationPayload;
  message?: string;
  /** 后端建系信息，用于绘制坐标轴（原点 + 三轴方向） */
  coordinateSystem?: CoordinateSystem | null;
  /** 当前选中条件/目标的绑定，用于高亮点线面 */
  highlightBinding?: ConditionBinding | null;
  /** 条件类型对应的图形标注（角度弧线、长度标签、垂直符号） */
  highlightAnnotation?: HighlightAnnotation | null;
  /** 点击画布空白处时取消高亮 */
  onClearHighlight?: () => void;
};

/* ===== 颜色 ===== */
const COLOR_BG = 0xffffff;
const COLOR_POINT = 0x334155;
const COLOR_EDGE = 0x475569;
const COLOR_AUX = 0x94a3b8;
const COLOR_TARGET = 0xea580c;
const COLOR_HIGHLIGHT = 0x4f46e5;
const COLOR_FACE = 0x6366f1;
const COLOR_FACE_OUTLINE = 0x94a3b8;

/* 坐标轴：用常规 RGB 区分三轴，取较柔和的色调，避免喧宾夺主 */
const COLOR_AXIS_X = 0xef4444;
const COLOR_AXIS_Y = 0x22c55e;
const COLOR_AXIS_Z = 0x3b82f6;

/** 点悬停命中阈值（屏幕像素） */
const HOVER_PX = 18;

/**
 * 数学坐标 [x, y, z] → Three.js 渲染坐标 [x, z, -y]，
 * 使数学 z 轴（几何体高度方向）成为屏幕中的竖直方向。
 * 这是一个线性映射，位置与方向向量均可用同一函数转换。
 */
function toRenderVec(position: number[] | null | undefined): THREE.Vector3 | null {
  if (!isVec3(position)) {
    return null;
  }
  return new THREE.Vector3(position[0], position[2], -position[1]);
}

function formatCoord(value: number): string {
  return `${Math.round(value * 100) / 100}`;
}

/** 点坐标 tooltip 文本：使用后端原始数学坐标，如 "A₁(2, 0, 2)" */
function mathCoordText(name: string, position: number[]): string {
  const label = toSubscriptLabel(name);
  if (!isVec3(position)) {
    return label;
  }
  return `${label}(${formatCoord(position[0])}, ${formatCoord(position[1])}, ${formatCoord(position[2])})`;
}

/** A1 -> A₁ */
function toSubscriptLabel(text: string): string {
  const subscripts = "₀₁₂₃₄₅₆₇₈₉";
  return text.replace(/\d/g, (digit) => subscripts[Number(digit)]);
}

function isVec3(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

function formatLength(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded}`;
}

type SceneRefs = {
  renderer: THREE.WebGLRenderer;
  camera: THREE.OrthographicCamera;
  controls: OrbitControls;
  threeScene: THREE.Scene;
  pointMeshes: Map<string, THREE.Mesh>;
  segmentLines: Map<string, THREE.Line>;
  faceMeshes: Map<string, THREE.Mesh>;
  /** 面描边线框，与 faceMeshes 同 key */
  faceOutlines: Map<string, THREE.LineLoop>;
  /** 点名标签 + 该点的数学坐标文本（用于悬停 tooltip） */
  labelData: Array<{
    element: HTMLDivElement;
    position: THREE.Vector3;
    coordText: string;
  }>;
  /** 条件标注（角度弧 / 垂直符号）的容器 */
  annotationGroup: THREE.Group;
  /** 标注产生的临时标签，切换高亮时移除 */
  annotationLabels: Array<{ element: HTMLDivElement; position: THREE.Vector3 }>;
  labelLayer: HTMLDivElement;
  /** 悬停时显示数学坐标的 tooltip */
  tooltip: HTMLDivElement;
  /** 最近一次指针在画布内的像素位置，null 表示移出 */
  mouseScreen: { x: number; y: number } | null;
  /** 坐标轴组（按建系绘制：粗轴 + 箭头 + xyz 标签），默认隐藏 */
  axesGroup: THREE.Group;
  sceneRadius: number;
  /** 场景包围盒中心，预设视角围绕它旋转 */
  center: THREE.Vector3;
  defaultCamera: { position: THREE.Vector3; target: THREE.Vector3; up: THREE.Vector3 };
  pointRadius: number;
  disposed: boolean;
};

/** 预设视角：单位方向向量 + 上方向（围绕包围盒中心放置相机） */
type PresetView = "default" | "top" | "bottom" | "front" | "left" | "right";

/** 清空角度弧线 / 垂直符号 / 临时标签 */
function clearAnnotations(refs: SceneRefs) {
  refs.annotationGroup.children.forEach((object) => {
    if (object instanceof THREE.Line || object instanceof THREE.Mesh) {
      object.geometry.dispose();
      const material = object.material;
      (Array.isArray(material) ? material : [material]).forEach((item) => item.dispose());
    }
  });
  refs.annotationGroup.clear();
  refs.annotationLabels.forEach(({ element }) => element.remove());
  refs.annotationLabels.length = 0;
}

function makeAnnotationLabel(
  refs: SceneRefs,
  text: string,
  position: THREE.Vector3,
) {
  const element = document.createElement("div");
  element.textContent = text;
  // 白底胶囊样式：字号加大，叠在图形上也清晰可读
  element.style.cssText =
    "position:absolute;transform:translate(-50%,-50%);font-size:15px;font-weight:700;color:#4338ca;pointer-events:none;user-select:none;white-space:nowrap;background:rgba(255,255,255,0.92);border:1px solid #c7d2fe;border-radius:9999px;padding:2px 10px;box-shadow:0 1px 4px rgba(15,23,42,0.12);";
  refs.labelLayer.appendChild(element);
  refs.annotationLabels.push({ element, position: position.clone() });
}

function makeAnnotationLine(refs: SceneRefs, points: THREE.Vector3[]) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({ color: COLOR_HIGHLIGHT });
  refs.annotationGroup.add(new THREE.Line(geometry, material));
}

/** 虚线标注（用于线面角的投影线、线面距离的垂线） */
function makeAnnotationDashedLine(
  refs: SceneRefs,
  points: THREE.Vector3[],
  unit: number,
) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineDashedMaterial({
    color: COLOR_HIGHLIGHT,
    dashSize: unit * 0.5,
    gapSize: unit * 0.35,
  });
  const line = new THREE.Line(geometry, material);
  line.computeLineDistances();
  refs.annotationGroup.add(line);
}

/* ===== 坐标轴构建（按后端建系绘制，结构清晰便于维护） ===== */

/** 单根坐标轴：圆柱轴杆 + 圆锥箭头，从局部原点沿 dir 指出 */
function buildAxisArrow(
  dir: THREE.Vector3,
  length: number,
  color: number,
  radius: number,
): THREE.Group {
  const group = new THREE.Group();
  const headLength = length * 0.12;
  const shaftLength = length - headLength;
  const material = new THREE.MeshBasicMaterial({ color });
  const normalized = dir.clone().normalize();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    normalized,
  );

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, shaftLength, 12),
    material,
  );
  shaft.quaternion.copy(quaternion);
  shaft.position.copy(normalized.clone().multiplyScalar(shaftLength / 2));
  group.add(shaft);

  const head = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 2.6, headLength, 16),
    material,
  );
  head.quaternion.copy(quaternion);
  head.position.copy(normalized.clone().multiplyScalar(shaftLength + headLength / 2));
  group.add(head);

  return group;
}

/** 轴标签 x / y / z：Canvas 贴图 Sprite，始终朝向相机、随轴组显隐 */
function makeAxisLabelSprite(text: string, color: number, size: number): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
    ctx.font = "bold 46px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 32, 34);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(size, size, size);
  return sprite;
}

/** 坐标轴组：按后端建系绘制三根带箭头的粗轴 + xyz 标签。
 *  原点取建系 origin 点；各轴沿 origin→端点方向；
 *  轴长按包围盒在该方向上的投影 + 余量，使箭头伸出几何体外侧。
 *  建系信息缺失时回退到"数学 xyz 经坐标转换后的方向"，置于世界原点。 */
function buildCoordinateAxes(
  coordSystem: CoordinateSystem | null | undefined,
  positionOf: (id: string) => THREE.Vector3 | null,
  bounds: THREE.Box3,
  sceneRadius: number,
): THREE.Group {
  const group = new THREE.Group();
  const radius = Math.max(sceneRadius * 0.006, 0.01);
  const labelSize = Math.max(sceneRadius * 0.14, 0.18);
  const margin = sceneRadius * 0.3;

  // 包围盒 8 个角，用于计算每根轴需要伸到多长
  const corners: THREE.Vector3[] = [];
  [bounds.min.x, bounds.max.x].forEach((x) => {
    [bounds.min.y, bounds.max.y].forEach((y) => {
      [bounds.min.z, bounds.max.z].forEach((z) => {
        corners.push(new THREE.Vector3(x, y, z));
      });
    });
  });

  const dirFromPair = (pair: unknown): THREE.Vector3 | null => {
    if (!Array.isArray(pair) || pair.length < 2) {
      return null;
    }
    const a = positionOf(String(pair[0]));
    const b = positionOf(String(pair[1]));
    if (!a || !b) {
      return null;
    }
    const dir = b.clone().sub(a);
    return dir.lengthSq() > 1e-9 ? dir.normalize() : null;
  };

  let origin: THREE.Vector3 | null = null;
  let axisDefs: Array<{ dir: THREE.Vector3; color: number; label: string }> = [];

  if (coordSystem && typeof coordSystem.origin === "string") {
    const resolvedOrigin = positionOf(coordSystem.origin);
    const xd = dirFromPair(coordSystem.x_axis);
    const yd = dirFromPair(coordSystem.y_axis);
    const zd = dirFromPair(coordSystem.z_axis);
    if (resolvedOrigin && (xd || yd || zd)) {
      origin = resolvedOrigin;
      if (xd) axisDefs.push({ dir: xd, color: COLOR_AXIS_X, label: "x" });
      if (yd) axisDefs.push({ dir: yd, color: COLOR_AXIS_Y, label: "y" });
      if (zd) axisDefs.push({ dir: zd, color: COLOR_AXIS_Z, label: "z" });
    }
  }

  // 回退：世界原点 + 数学 xyz 经转换后的方向（math y → render -z，math z → render +y）
  if (!origin || axisDefs.length === 0) {
    origin = new THREE.Vector3(0, 0, 0);
    axisDefs = [
      { dir: new THREE.Vector3(1, 0, 0), color: COLOR_AXIS_X, label: "x" },
      { dir: new THREE.Vector3(0, 0, -1), color: COLOR_AXIS_Y, label: "y" },
      { dir: new THREE.Vector3(0, 1, 0), color: COLOR_AXIS_Z, label: "z" },
    ];
  }

  const axisOrigin = origin;
  group.position.copy(axisOrigin);

  axisDefs.forEach(({ dir, color, label }) => {
    let maxProj = 0;
    corners.forEach((corner) => {
      maxProj = Math.max(maxProj, corner.clone().sub(axisOrigin).dot(dir));
    });
    const length = Math.max(maxProj, sceneRadius * 0.5) + margin;
    group.add(buildAxisArrow(dir, length, color, radius));
    const sprite = makeAxisLabelSprite(label, color, labelSize);
    sprite.position.copy(dir.clone().multiplyScalar(length + labelSize * 0.7));
    group.add(sprite);
  });

  return group;
}

/** 由面顶点拟合平面：返回单位法向量与平面上一点 / 质心 */
function computePlane(
  vertices: THREE.Vector3[],
): { normal: THREE.Vector3; point: THREE.Vector3; centroid: THREE.Vector3 } | null {
  if (vertices.length < 3) {
    return null;
  }
  const origin = vertices[0];
  let normal: THREE.Vector3 | null = null;
  for (let i = 1; i < vertices.length - 1 && !normal; i += 1) {
    const edge1 = vertices[i].clone().sub(origin);
    const edge2 = vertices[i + 1].clone().sub(origin);
    const cross = edge1.clone().cross(edge2);
    if (cross.lengthSq() > 1e-9) {
      normal = cross.normalize();
    }
  }
  if (!normal) {
    return null;
  }
  const centroid = new THREE.Vector3();
  vertices.forEach((vertex) => centroid.add(vertex));
  centroid.divideScalar(vertices.length);
  return { normal, point: origin.clone(), centroid };
}

export default function Scene3DViewer({
  scene,
  status,
  validation,
  message,
  coordinateSystem = null,
  highlightBinding = null,
  highlightAnnotation = null,
  onClearHighlight,
}: Scene3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<HTMLDivElement | null>(null);
  const refsRef = useRef<SceneRefs | null>(null);
  const [resetCounter, setResetCounter] = useState(0);
  /* ===== 观察体验开关（默认：简洁）===== */
  const [showAxes, setShowAxes] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  /** 标签开关用 ref 暴露给渲染循环，避免每帧重建 */
  const showLabelsRef = useRef(true);

  const statusOk = status === "ok";
  const validationFailed = validation?.valid === false;
  const sceneKey = useMemo(() => JSON.stringify(scene ?? null), [scene]);
  const coordKey = useMemo(
    () => JSON.stringify(coordinateSystem ?? null),
    [coordinateSystem],
  );
  const hasRenderableScene = Boolean(
    statusOk &&
      validation?.valid === true &&
      scene &&
      Array.isArray(scene.points) &&
      Array.isArray(scene.segments),
  );

  /* ===== 构建三维场景 ===== */
  useEffect(() => {
    if (!hasRenderableScene || !containerRef.current || !labelLayerRef.current || !scene) {
      return;
    }

    const container = containerRef.current;
    const labelLayer = labelLayerRef.current;
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 480;

    const style = scene.style ?? {};
    const points = (scene.points ?? []).filter((point) => isVec3(point.position));
    const segments = scene.segments ?? [];
    const faces = scene.faces ?? [];

    const pointMap = new Map<string, ScenePoint>();
    points.forEach((point) => pointMap.set(point.id, point));
    // 统一的数学→渲染坐标转换：点 / 线 / 面 / 标签 / 轴 / 相机 全部经此函数
    const positionOf = (id: string): THREE.Vector3 | null => {
      const point = pointMap.get(id);
      return point ? toRenderVec(point.position) : null;
    };

    /* 包围盒，用于自适应相机和点半径 */
    const bounds = new THREE.Box3();
    points.forEach((point) => {
      const position = positionOf(point.id);
      if (position) {
        bounds.expandByPoint(position);
      }
    });
    if (bounds.isEmpty()) {
      bounds.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
    }
    const center = bounds.getCenter(new THREE.Vector3());
    const sceneRadius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 1);
    const pointRadius =
      typeof style.pointRadius === "number"
        ? style.pointRadius
        : Math.min(Math.max(sceneRadius * 0.015, 0.025), 0.06);

    /* 渲染器 / 场景 / 相机 */
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(COLOR_BG, 1);
    container.appendChild(renderer.domElement);

    const threeScene = new THREE.Scene();
    threeScene.add(new THREE.AmbientLight(0xffffff, 1.2));
    const directional = new THREE.DirectionalLight(0xffffff, 0.8);
    directional.position.set(3, 5, 4);
    threeScene.add(directional);

    // 正交相机：高中立体几何观察平行 / 垂直 / 比例更准确，视域按场景包围球自适应
    const halfHeight = sceneRadius * 1.4;
    const halfWidth = halfHeight * (width / height);
    const camera = new THREE.OrthographicCamera(
      -halfWidth,
      halfWidth,
      halfHeight,
      -halfHeight,
      -1000,
      1000,
    );
    const cameraHint = scene.camera ?? {};
    // 相机提示若由后端给出，按数学坐标同样转换到渲染空间
    const cameraPosition =
      toRenderVec(cameraHint.position) ??
      center
        .clone()
        .add(new THREE.Vector3(1.6, 1.2, 1.8).normalize().multiplyScalar(sceneRadius * 3));
    const cameraTarget = toRenderVec(cameraHint.target) ?? center.clone();
    const cameraUp = toRenderVec(cameraHint.up);
    if (cameraUp) {
      camera.up.copy(cameraUp);
    }
    camera.position.copy(cameraPosition);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(cameraTarget);
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.update();

    /* ---- 点：小球体 ---- */
    const pointMeshes = new Map<string, THREE.Mesh>();
    const sphereGeometry = new THREE.SphereGeometry(1, 20, 20);
    points.forEach((point) => {
      if (point.visible === false) {
        return;
      }
      const position = positionOf(point.id);
      if (!position) {
        return;
      }
      const material = new THREE.MeshBasicMaterial({ color: COLOR_POINT });
      const mesh = new THREE.Mesh(sphereGeometry, material);
      mesh.scale.setScalar(pointRadius);
      mesh.position.copy(position);
      threeScene.add(mesh);
      pointMeshes.set(point.id, mesh);
    });

    /* ---- 线段：简洁线框 ---- */
    const segmentLines = new Map<string, THREE.Line>();
    segments.forEach((segment) => {
      if (segment.visible === false) {
        return;
      }
      const from = positionOf(segment.from);
      const to = positionOf(segment.to);
      if (!from || !to) {
        return;
      }
      const isTarget = segment.role === "target";
      const isAux = segment.role === "auxiliary" || segment.role === "aux";
      const material = new THREE.LineBasicMaterial({
        color: isTarget ? COLOR_TARGET : isAux ? COLOR_AUX : COLOR_EDGE,
        linewidth: typeof style.lineWidth === "number" ? style.lineWidth : 1,
      });
      const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
      const line = new THREE.Line(geometry, material);
      threeScene.add(line);
      segmentLines.set(segment.id, line);
    });

    /* ---- 面：淡填充 + 描边线框（四边形拆三角形 / 扇形分割） ---- */
    const faceMeshes = new Map<string, THREE.Mesh>();
    const faceOutlines = new Map<string, THREE.LineLoop>();
    faces.forEach((face) => {
      const vertices = (face.vertices ?? [])
        .map((id) => positionOf(id))
        .filter((vec): vec is THREE.Vector3 => vec !== null);
      if (vertices.length < 3) {
        return;
      }
      const triangles: number[] = [];
      for (let i = 1; i < vertices.length - 1; i += 1) {
        const tri = [vertices[0], vertices[i], vertices[i + 1]];
        tri.forEach((vec) => triangles.push(vec.x, vec.y, vec.z));
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(triangles, 3),
      );
      geometry.computeVertexNormals();
      const opacity =
        typeof face.opacity === "number"
          ? face.opacity
          : typeof style.faceOpacity === "number"
            ? style.faceOpacity
            : 0.12;
      const material = new THREE.MeshBasicMaterial({
        color: COLOR_FACE,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      // 默认隐藏，由显示开关 / 高亮联动 effect 驱动可见性
      mesh.visible = false;
      mesh.renderOrder = -1;
      threeScene.add(mesh);
      faceMeshes.set(face.id, mesh);

      // 描边：让面有清晰边界，避免"一片色块"
      const outlineGeometry = new THREE.BufferGeometry().setFromPoints(vertices);
      const outlineMaterial = new THREE.LineBasicMaterial({
        color: COLOR_FACE_OUTLINE,
        transparent: true,
        opacity: 0.9,
      });
      const outline = new THREE.LineLoop(outlineGeometry, outlineMaterial);
      outline.visible = false;
      threeScene.add(outline);
      faceOutlines.set(face.id, outline);
    });

    /* ---- 标签：HTML overlay，跟随投影位置 ---- */
    const labelData: SceneRefs["labelData"] = [];
    labelLayer.textContent = "";
    points.forEach((point) => {
      if (point.visible === false) {
        return;
      }
      const position = positionOf(point.id);
      if (!position) {
        return;
      }
      const labelText = scene.labels?.find(
        (label) => label.target === point.id || label.id === point.id,
      )?.text;
      const displayName = labelText || point.label || point.id;
      const element = document.createElement("div");
      element.textContent = toSubscriptLabel(displayName);
      element.dataset.pointId = point.id;
      element.style.cssText =
        "position:absolute;transform:translate(6px,-14px);font-size:13px;font-weight:600;color:#334155;pointer-events:none;user-select:none;text-shadow:0 0 3px #fff,0 0 3px #fff;";
      labelLayer.appendChild(element);
      labelData.push({
        element,
        position,
        coordText: mathCoordText(displayName, point.position),
      });
    });

    /* ---- 坐标轴（按建系绘制，默认隐藏，由开关 effect 控制） ---- */
    const axesGroup = buildCoordinateAxes(coordinateSystem, positionOf, bounds, sceneRadius);
    axesGroup.visible = false;
    threeScene.add(axesGroup);

    /* ---- 悬停坐标 tooltip ---- */
    const tooltip = document.createElement("div");
    tooltip.style.cssText =
      "position:absolute;display:none;transform:translate(12px,-50%);font-size:12px;font-weight:600;color:#fff;background:#0f172a;border-radius:6px;padding:3px 8px;white-space:nowrap;pointer-events:none;z-index:5;box-shadow:0 2px 8px rgba(15,23,42,0.25);";
    labelLayer.appendChild(tooltip);

    const refs: SceneRefs = {
      renderer,
      camera,
      controls,
      threeScene,
      pointMeshes,
      segmentLines,
      faceMeshes,
      faceOutlines,
      labelData,
      annotationGroup: new THREE.Group(),
      annotationLabels: [],
      labelLayer,
      tooltip,
      mouseScreen: null,
      axesGroup,
      sceneRadius,
      center: center.clone(),
      defaultCamera: {
        position: cameraPosition.clone(),
        target: cameraTarget.clone(),
        up: camera.up.clone(),
      },
      pointRadius,
      disposed: false,
    };
    threeScene.add(refs.annotationGroup);
    refsRef.current = refs;

    /* 渲染循环：同步标签投影位置 + 悬停坐标 tooltip */
    const projected = new THREE.Vector3();
    let lastLabelFont = -1;
    const animate = () => {
      if (refs.disposed) {
        return;
      }
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(threeScene, camera);

      const screenWidth = renderer.domElement.clientWidth;
      const screenHeight = renderer.domElement.clientHeight;

      // 点标签随缩放适当变大 / 变小，但限制在可读区间（不严格等比）
      const fontPx = Math.max(11, Math.min(22, 13 * (camera.zoom || 1)));
      const fontChanged = Math.abs(fontPx - lastLabelFont) > 0.4;
      if (fontChanged) {
        lastLabelFont = fontPx;
      }

      const allLabels: Array<{
        element: HTMLDivElement;
        position: THREE.Vector3;
        coordText?: string;
      }> = [...labelData, ...refs.annotationLabels];

      let hoverText: string | null = null;
      let hoverX = 0;
      let hoverY = 0;
      let hoverDist = HOVER_PX;

      allLabels.forEach(({ element, position, coordText }) => {
        projected.copy(position).project(camera);
        const onScreen = projected.z < 1;
        const sx = ((projected.x + 1) / 2) * screenWidth;
        const sy = ((1 - projected.y) / 2) * screenHeight;

        // 点名标签受"显示标签"开关控制；条件标注标签不受影响
        const isPointName = Boolean(element.dataset.pointId);
        const labelVisible = onScreen && !(isPointName && !showLabelsRef.current);
        element.style.display = labelVisible ? "block" : "none";
        if (labelVisible) {
          element.style.left = `${sx}px`;
          element.style.top = `${sy}px`;
        }
        if (isPointName && fontChanged) {
          element.style.fontSize = `${fontPx}px`;
        }

        // 悬停命中检测（无论点名标签是否隐藏都可悬停查看坐标）
        if (onScreen && coordText && refs.mouseScreen) {
          const distance = Math.hypot(sx - refs.mouseScreen.x, sy - refs.mouseScreen.y);
          if (distance < hoverDist) {
            hoverDist = distance;
            hoverText = coordText;
            hoverX = sx;
            hoverY = sy;
          }
        }
      });

      if (hoverText) {
        refs.tooltip.textContent = hoverText;
        refs.tooltip.style.display = "block";
        refs.tooltip.style.left = `${hoverX}px`;
        refs.tooltip.style.top = `${hoverY}px`;
      } else {
        refs.tooltip.style.display = "none";
      }
    };
    animate();

    const handleResize = () => {
      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (!nextWidth || !nextHeight) {
        return;
      }
      const aspect = nextWidth / nextHeight;
      const halfH = sceneRadius * 1.4;
      camera.left = -halfH * aspect;
      camera.right = halfH * aspect;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      refs.disposed = true;
      refsRef.current = null;
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      threeScene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          object.geometry.dispose();
          const material = object.material;
          (Array.isArray(material) ? material : [material]).forEach((item) =>
            item.dispose(),
          );
        } else if (object instanceof THREE.Sprite) {
          object.material.map?.dispose();
          object.material.dispose();
        }
      });
      labelLayer.textContent = "";
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey, coordKey, hasRenderableScene, resetCounter]);

  /* ===== 高亮：根据 binding 更新材质，id 找不到时静默跳过 ===== */
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs || !scene) {
      return;
    }

    const highlightPoints = new Set(highlightBinding?.points ?? []);
    const highlightSegments = new Set(highlightBinding?.segments ?? []);
    const highlightFaces = new Set(highlightBinding?.faces ?? []);

    refs.pointMeshes.forEach((mesh, id) => {
      const material = mesh.material as THREE.MeshBasicMaterial;
      const highlighted = highlightPoints.has(id);
      material.color.setHex(highlighted ? COLOR_HIGHLIGHT : COLOR_POINT);
      mesh.scale.setScalar(highlighted ? refs.pointRadius * 1.6 : refs.pointRadius);
    });
    refs.labelData.forEach(({ element }) => {
      const highlighted = highlightPoints.has(element.dataset.pointId ?? "");
      element.style.color = highlighted ? "#4f46e5" : "#334155";
    });

    refs.segmentLines.forEach((line, id) => {
      const material = line.material as THREE.LineBasicMaterial;
      const segment = scene.segments?.find((item) => item.id === id);
      const highlighted = highlightSegments.has(id);
      if (highlighted) {
        material.color.setHex(COLOR_HIGHLIGHT);
        material.linewidth = scene.style?.highlightLineWidth ?? 2;
      } else {
        const isTarget = segment?.role === "target";
        const isAux = segment?.role === "auxiliary" || segment?.role === "aux";
        material.color.setHex(
          isTarget ? COLOR_TARGET : isAux ? COLOR_AUX : COLOR_EDGE,
        );
        material.linewidth = scene.style?.lineWidth ?? 1;
      }
    });

    refs.faceMeshes.forEach((mesh, id) => {
      const face = scene.faces?.find((item) => item.id === id);
      const highlighted = highlightFaces.has(id);
      // 面默认隐藏，仅在条件 / 目标高亮涉及该面时临时显示
      mesh.visible = highlighted;
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.opacity = highlighted
        ? Math.max(face?.opacity ?? 0.12, 0.15)
        : (face?.opacity ?? scene.style?.faceOpacity ?? 0.12);

      const outline = refs.faceOutlines.get(id);
      if (outline) {
        outline.visible = mesh.visible;
        const outlineMaterial = outline.material as THREE.LineBasicMaterial;
        outlineMaterial.color.setHex(
          highlighted ? COLOR_HIGHLIGHT : COLOR_FACE_OUTLINE,
        );
        outlineMaterial.opacity = highlighted ? 1 : 0.9;
      }
    });

    /* ---- 条件标注：角度弧线 / 长度标签 / 垂直符号 ---- */
    clearAnnotations(refs);

    if (highlightBinding && highlightAnnotation) {
      const pointPos = new Map<string, THREE.Vector3>();
      (scene.points ?? []).forEach((point) => {
        const rendered = toRenderVec(point.position);
        if (rendered) {
          pointPos.set(point.id, rendered);
        }
      });

      // 把绑定线段解析为 {端点 id + 坐标}，找不到的静默跳过
      const resolvedSegments = (highlightBinding.segments ?? [])
        .map((segmentId) => {
          const segment = scene.segments?.find((item) => item.id === segmentId);
          if (!segment) {
            return null;
          }
          const va = pointPos.get(segment.from);
          const vb = pointPos.get(segment.to);
          if (!va || !vb) {
            return null;
          }
          return { a: segment.from, b: segment.to, va, vb };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const { kind, valueText } = highlightAnnotation;
      const radius = refs.sceneRadius * 0.18;

      if (kind === "length") {
        // 长度：标在线段中点旁
        resolvedSegments.forEach((segment, index) => {
          const mid = segment.va.clone().add(segment.vb).multiplyScalar(0.5);
          const text =
            valueText && (resolvedSegments.length === 1 || index === 0)
              ? valueText
              : formatLength(segment.va.distanceTo(segment.vb));
          makeAnnotationLabel(refs, text, mid);
        });
      } else if (kind === "region") {
        // 体积 / 面积：相关点的几何中心显示数值标签，面本身已淡染+描边
        if (valueText) {
          const involved = new Set<string>([
            ...(highlightBinding.points ?? []),
            ...resolvedSegments.flatMap((segment) => [segment.a, segment.b]),
            ...(highlightBinding.faces ?? []).flatMap(
              (faceId) =>
                scene.faces?.find((item) => item.id === faceId)?.vertices ?? [],
            ),
          ]);
          const centroid = new THREE.Vector3();
          let count = 0;
          involved.forEach((pointId) => {
            const position = pointPos.get(pointId);
            if (position) {
              centroid.add(position);
              count += 1;
            }
          });
          if (count > 0) {
            centroid.divideScalar(count);
            makeAnnotationLabel(refs, valueText, centroid);
          }
        }
      } else if (kind === "line_plane_angle" || kind === "line_plane_distance") {
        // 线面角 / 线面距离：需要一条直线（线段）+ 一个平面（面）
        const seg = resolvedSegments[0];
        const planeFaceId = highlightBinding.faces?.[0];
        const planeFace = planeFaceId
          ? scene.faces?.find((item) => item.id === planeFaceId)
          : undefined;
        const planeVerts = (planeFace?.vertices ?? [])
          .map((id) => pointPos.get(id))
          .filter((v): v is THREE.Vector3 => Boolean(v));
        const plane = computePlane(planeVerts);
        const unit = refs.sceneRadius * 0.12;

        if (seg && plane) {
          const { normal, point } = plane;
          const signedDist = (q: THREE.Vector3) => q.clone().sub(point).dot(normal);

          if (kind === "line_plane_distance") {
            // 线面距离：从线段中点向平面作垂线，标注距离
            const mid = seg.va.clone().add(seg.vb).multiplyScalar(0.5);
            const dist = signedDist(mid);
            const foot = mid.clone().sub(normal.clone().multiplyScalar(dist));
            makeAnnotationDashedLine(refs, [mid, foot], unit);
            const labelPos = mid.clone().add(foot).multiplyScalar(0.5);
            makeAnnotationLabel(refs, valueText ?? formatLength(Math.abs(dist)), labelPos);
          } else {
            // 线面角：取靠近平面的端点为足，将另一端点投影到平面，
            // 在足处画"直线—投影"夹角弧并标注角度
            const dA = signedDist(seg.va);
            const dB = signedDist(seg.vb);
            const footIsA = Math.abs(dA) <= Math.abs(dB);
            const foot = footIsA ? seg.va : seg.vb;
            const apex = footIsA ? seg.vb : seg.va;
            const apexDist = footIsA ? dB : dA;
            const footDist = footIsA ? dA : dB;
            const apexProjected = apex.clone().sub(normal.clone().multiplyScalar(apexDist));

            if (
              Math.abs(footDist) <= refs.sceneRadius * 0.06 &&
              apexProjected.distanceTo(foot) > 1e-6
            ) {
              // 投影线（虚线）：足 → 投影点
              makeAnnotationDashedLine(refs, [foot, apexProjected], unit);
              // 夹角弧线
              const dir1 = apex.clone().sub(foot).normalize();
              const dir2 = apexProjected.clone().sub(foot).normalize();
              const arcRadius = refs.sceneRadius * 0.18;
              const arcPoints: THREE.Vector3[] = [];
              const samples = 24;
              for (let i = 0; i <= samples; i += 1) {
                const t = i / samples;
                const direction = dir1
                  .clone()
                  .multiplyScalar(1 - t)
                  .add(dir2.clone().multiplyScalar(t))
                  .normalize();
                arcPoints.push(foot.clone().add(direction.multiplyScalar(arcRadius)));
              }
              makeAnnotationLine(refs, arcPoints);
              const angleDeg = THREE.MathUtils.radToDeg(dir1.angleTo(dir2));
              const bisector = dir1.clone().add(dir2).normalize();
              const labelPos = foot.clone().add(bisector.multiplyScalar(arcRadius * 1.6));
              makeAnnotationLabel(refs, valueText ?? `${Math.round(angleDeg)}°`, labelPos);
            } else {
              // 退化：直线两端都不在平面上，画整段在平面上的投影并标注角度文本
              makeAnnotationDashedLine(refs, [apex, apexProjected], unit);
              const mid = apex.clone().add(apexProjected).multiplyScalar(0.5);
              if (valueText) {
                makeAnnotationLabel(refs, valueText, mid);
              }
            }
          }
        } else if (seg && valueText) {
          // 无平面信息时，至少在直线中点显示数值
          const mid = seg.va.clone().add(seg.vb).multiplyScalar(0.5);
          makeAnnotationLabel(refs, valueText, mid);
        }
      } else {
        // 角度 / 垂直都需要：顶点 + 两条边方向
        let vertex: THREE.Vector3 | null = null;
        let dir1: THREE.Vector3 | null = null;
        let dir2: THREE.Vector3 | null = null;

        // 优先从两条共端点的线段推断
        outer: for (let i = 0; i < resolvedSegments.length; i += 1) {
          for (let j = i + 1; j < resolvedSegments.length; j += 1) {
            const s1 = resolvedSegments[i];
            const s2 = resolvedSegments[j];
            const sharedId = [s1.a, s1.b].find((id) => id === s2.a || id === s2.b);
            if (!sharedId) {
              continue;
            }
            const v = pointPos.get(sharedId);
            const other1 = pointPos.get(s1.a === sharedId ? s1.b : s1.a);
            const other2 = pointPos.get(s2.a === sharedId ? s2.b : s2.a);
            if (v && other1 && other2) {
              vertex = v;
              dir1 = other1.clone().sub(v).normalize();
              dir2 = other2.clone().sub(v).normalize();
              break outer;
            }
          }
        }

        // 退化：∠ABC 形式的三个点，中间点为顶点
        if (!vertex && (highlightBinding.points?.length ?? 0) >= 3) {
          const ids = highlightBinding.points as string[];
          const v = pointPos.get(ids[1]);
          const arm1 = pointPos.get(ids[0]);
          const arm2 = pointPos.get(ids[2]);
          if (v && arm1 && arm2) {
            vertex = v;
            dir1 = arm1.clone().sub(v).normalize();
            dir2 = arm2.clone().sub(v).normalize();
          }
        }

        if (vertex && dir1 && dir2) {
          if (kind === "angle") {
            // 弧线：在两边方向之间插值采样
            const arcPoints: THREE.Vector3[] = [];
            const samples = 24;
            for (let i = 0; i <= samples; i += 1) {
              const t = i / samples;
              const direction = dir1
                .clone()
                .multiplyScalar(1 - t)
                .add(dir2.clone().multiplyScalar(t))
                .normalize();
              arcPoints.push(vertex.clone().add(direction.multiplyScalar(radius)));
            }
            makeAnnotationLine(refs, arcPoints);

            const angleDeg = THREE.MathUtils.radToDeg(dir1.angleTo(dir2));
            const bisector = dir1.clone().add(dir2).normalize();
            const labelPos = vertex.clone().add(bisector.multiplyScalar(radius * 1.6));
            makeAnnotationLabel(refs, valueText ?? `${Math.round(angleDeg)}°`, labelPos);
          } else {
            // 垂直符号：顶点处的小方块
            const side = radius * 0.55;
            const p1 = vertex.clone().add(dir1.clone().multiplyScalar(side));
            const p2 = p1.clone().add(dir2.clone().multiplyScalar(side));
            const p3 = vertex.clone().add(dir2.clone().multiplyScalar(side));
            makeAnnotationLine(refs, [p1, p2, p3]);
          }
        }
      }
    }
  }, [highlightBinding, highlightAnnotation, scene, sceneKey, resetCounter]);

  /* ===== 显示开关同步：坐标轴 / 点标签 ===== */
  useEffect(() => {
    showLabelsRef.current = showLabels;
    const refs = refsRef.current;
    if (!refs) {
      return;
    }
    refs.axesGroup.visible = showAxes;
  }, [showAxes, showLabels, sceneKey, coordKey, resetCounter]);

  /* ===== 预设视角：围绕包围盒中心放置相机，正交 / 透视通用 ===== */
  const applyView = (preset: PresetView) => {
    const refs = refsRef.current;
    if (!refs) {
      return;
    }
    const { camera, controls, center, sceneRadius, defaultCamera } = refs;

    if (preset === "default") {
      camera.up.copy(defaultCamera.up);
      camera.position.copy(defaultCamera.position);
      controls.target.copy(defaultCamera.target);
      controls.update();
      return;
    }

    const distance = sceneRadius * 3;
    const dirMap: Record<Exclude<PresetView, "default">, [THREE.Vector3, THREE.Vector3]> = {
      // [相机方向, 上方向]
      top: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)],
      bottom: [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1)],
      front: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
      left: [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
      right: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
    };
    const [dir, up] = dirMap[preset];
    camera.up.copy(up);
    camera.position.copy(center.clone().add(dir.multiplyScalar(distance)));
    controls.target.copy(center);
    controls.update();
  };

  /* ===== 渲染门控：status / validation 不满足时显示提示 ===== */
  if (validationFailed) {
    const constraintErrors = validation?.constraint_errors ?? [];

    return (
      <div className="flex h-full min-h-[360px] flex-col justify-center rounded-2xl border border-[#fecaca] bg-white p-6 shadow-sm">
        <div className="flex flex-col justify-center gap-4 text-center">
          <div className="mx-auto max-w-xl space-y-2">
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#fee2e2] text-lg">
              ⚠️
            </span>
            <h3 className="text-base font-semibold text-[#dc2626]">
              几何建模未通过校验，已阻止错误图形渲染。
            </h3>
            {message ? (
              <p className="text-sm leading-6 text-[#475569]">{message}</p>
            ) : null}
          </div>
          {constraintErrors.length ? (
            <ul className="mx-auto w-full max-w-xl space-y-2 text-left text-sm leading-6 text-[#dc2626]">
              {constraintErrors.map((item, index) => (
                <li key={`${item}-${index}`} className="rounded-md bg-[#fef2f2] px-3 py-2">
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    );
  }

  if (!hasRenderableScene) {
    return (
      <div className="flex h-full min-h-[360px] flex-col justify-center rounded-2xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-6">
        <div className="flex flex-col items-center justify-center gap-3 text-center text-sm text-[#64748b]">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#e0e7ff] text-xl">
            🧊
          </span>
          <h3 className="text-base font-semibold text-[#334155]">
            {status && !statusOk ? "解析未成功，暂无法渲染" : "暂无可视化结果"}
          </h3>
          {message ? <p className="max-w-xl leading-6">{message}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative h-full min-h-[440px] w-full overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_4px_24px_rgba(15,23,42,0.06)]"
      onPointerDown={(event) => {
        // 记录按下位置，区分拖拽旋转与单击空白
        (event.currentTarget as HTMLDivElement).dataset.downAt = `${event.clientX},${event.clientY}`;
      }}
      onPointerUp={(event) => {
        const downAt = (event.currentTarget as HTMLDivElement).dataset.downAt;
        if (!downAt) {
          return;
        }
        const [x, y] = downAt.split(",").map(Number);
        const moved = Math.hypot(event.clientX - x, event.clientY - y);
        if (moved < 4) {
          onClearHighlight?.();
        }
      }}
      onPointerMove={(event) => {
        const refs = refsRef.current;
        if (!refs) {
          return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        refs.mouseScreen = {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        };
      }}
      onPointerLeave={() => {
        const refs = refsRef.current;
        if (refs) {
          refs.mouseScreen = null;
        }
      }}
    >
      <div ref={containerRef} className="absolute inset-0" />
      <div
        ref={labelLayerRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      {/* 左上角：显示开关 + 预设视角 */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-[#e2e8f0] bg-white/90 text-xs font-medium shadow-sm backdrop-blur">
          {(
            [
              ["坐标轴", showAxes, () => setShowAxes((v) => !v)],
              ["标签", showLabels, () => setShowLabels((v) => !v)],
            ] as Array<[string, boolean, () => void]>
          ).map(([label, active, onClick], index) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className={`px-2.5 py-1.5 transition-colors ${
                index > 0 ? "border-l border-[#e2e8f0]" : ""
              } ${
                active
                  ? "bg-[#4f46e5] text-white"
                  : "text-[#475569] hover:text-[#4f46e5]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 预设视角下拉 */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setViewMenuOpen((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white/90 px-2.5 py-1.5 text-xs font-medium text-[#475569] shadow-sm backdrop-blur transition-colors hover:text-[#4f46e5]"
          >
            视角
            <span className={`transition-transform ${viewMenuOpen ? "rotate-180" : ""}`}>
              ▾
            </span>
          </button>
          {viewMenuOpen ? (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setViewMenuOpen(false)}
              />
              <div className="absolute left-0 top-full z-20 mt-1 w-28 overflow-hidden rounded-lg border border-[#e2e8f0] bg-white text-xs font-medium text-[#475569] shadow-lg">
                {(
                  [
                    ["默认视角", "default"],
                    ["俯视", "top"],
                    ["正视底面", "bottom"],
                    ["正视侧面", "front"],
                    ["左视", "left"],
                    ["右视", "right"],
                  ] as Array<[string, PresetView]>
                ).map(([label, preset]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      applyView(preset);
                      setViewMenuOpen(false);
                    }}
                    className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[#e0e7ff] hover:text-[#4f46e5]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* 右上角：重置视角 */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setResetCounter((value) => value + 1)}
          className="rounded-lg border border-[#e2e8f0] bg-white/90 px-3 py-1.5 text-xs font-medium text-[#334155] shadow-sm backdrop-blur transition-colors hover:border-[#4f46e5] hover:text-[#4f46e5]"
        >
          重置视角
        </button>
      </div>

      {/* 操作提示：左下角 */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-md bg-white/80 px-2.5 py-1 text-[11px] text-[#64748b] shadow-sm backdrop-blur">
        左键旋转 · 滚轮缩放 · 右键平移 · 悬停查看坐标 · 点击空白取消高亮
      </div>
    </div>
  );
}
