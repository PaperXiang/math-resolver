"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  ConditionBinding,
  ScenePayload,
  ScenePoint,
  ValidationPayload,
} from "@/types/workflow";

type HighlightAnnotation = {
  /** 标注种类：角度 / 长度 / 垂直 */
  kind: "angle" | "length" | "perpendicular";
  /** 显示文本（如 "60°"、"2√3"），缺省时按几何坐标实测计算 */
  valueText?: string;
};

type Scene3DViewerProps = {
  scene?: ScenePayload;
  status?: string;
  validation?: ValidationPayload;
  message?: string;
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
const COLOR_FACE = 0x4f46e5;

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
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  controls: OrbitControls;
  threeScene: THREE.Scene;
  pointMeshes: Map<string, THREE.Mesh>;
  segmentLines: Map<string, THREE.Line>;
  faceMeshes: Map<string, THREE.Mesh>;
  labelData: Array<{ element: HTMLDivElement; position: THREE.Vector3 }>;
  /** 条件标注（角度弧 / 垂直符号）的容器 */
  annotationGroup: THREE.Group;
  /** 标注产生的临时标签，切换高亮时移除 */
  annotationLabels: Array<{ element: HTMLDivElement; position: THREE.Vector3 }>;
  labelLayer: HTMLDivElement;
  sceneRadius: number;
  defaultCamera: { position: THREE.Vector3; target: THREE.Vector3 };
  pointRadius: number;
  disposed: boolean;
};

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
  element.style.cssText =
    "position:absolute;transform:translate(-50%,-50%);font-size:12px;font-weight:600;color:#4f46e5;pointer-events:none;user-select:none;white-space:nowrap;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 4px #fff;";
  refs.labelLayer.appendChild(element);
  refs.annotationLabels.push({ element, position: position.clone() });
}

function makeAnnotationLine(refs: SceneRefs, points: THREE.Vector3[]) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({ color: COLOR_HIGHLIGHT });
  refs.annotationGroup.add(new THREE.Line(geometry, material));
}

export default function Scene3DViewer({
  scene,
  status,
  validation,
  message,
  highlightBinding = null,
  highlightAnnotation = null,
  onClearHighlight,
}: Scene3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<HTMLDivElement | null>(null);
  const refsRef = useRef<SceneRefs | null>(null);
  const [resetCounter, setResetCounter] = useState(0);
  /** 相机类型：默认正交（贴近课本立体几何画法），可切换透视 */
  const [cameraType, setCameraType] = useState<"orthographic" | "perspective">(
    "orthographic",
  );

  const statusOk = status === "ok";
  const validationFailed = validation?.valid === false;
  const sceneKey = useMemo(() => JSON.stringify(scene ?? null), [scene]);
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
    const showFaces = style.showFaces !== false;

    const pointMap = new Map<string, ScenePoint>();
    points.forEach((point) => pointMap.set(point.id, point));
    const positionOf = (id: string): THREE.Vector3 | null => {
      const point = pointMap.get(id);
      if (!point || !isVec3(point.position)) {
        return null;
      }
      return new THREE.Vector3(
        point.position[0],
        point.position[1],
        point.position[2],
      );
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

    const camera =
      cameraType === "orthographic"
        ? (() => {
            // 正交相机：视域按场景包围球自适应
            const halfHeight = sceneRadius * 1.4;
            const halfWidth = halfHeight * (width / height);
            return new THREE.OrthographicCamera(
              -halfWidth,
              halfWidth,
              halfHeight,
              -halfHeight,
              -1000,
              1000,
            );
          })()
        : new THREE.PerspectiveCamera(45, width / height, 0.01, 1000);
    const cameraHint = scene.camera ?? {};
    const cameraPosition = isVec3(cameraHint.position)
      ? new THREE.Vector3(...(cameraHint.position.slice(0, 3) as [number, number, number]))
      : center
          .clone()
          .add(new THREE.Vector3(1.6, 1.2, 1.8).normalize().multiplyScalar(sceneRadius * 3));
    const cameraTarget = isVec3(cameraHint.target)
      ? new THREE.Vector3(...(cameraHint.target.slice(0, 3) as [number, number, number]))
      : center.clone();
    if (isVec3(cameraHint.up)) {
      camera.up.set(cameraHint.up[0], cameraHint.up[1], cameraHint.up[2]);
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

    /* ---- 面：半透明辅助面（四边形拆三角形 / 扇形分割） ---- */
    const faceMeshes = new Map<string, THREE.Mesh>();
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
            : 0.18;
      const material = new THREE.MeshBasicMaterial({
        color: COLOR_FACE,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = showFaces && face.visible === true;
      mesh.renderOrder = -1;
      threeScene.add(mesh);
      faceMeshes.set(face.id, mesh);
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
      const element = document.createElement("div");
      element.textContent = toSubscriptLabel(labelText || point.label || point.id);
      element.dataset.pointId = point.id;
      element.style.cssText =
        "position:absolute;transform:translate(6px,-14px);font-size:13px;font-weight:600;color:#334155;pointer-events:none;user-select:none;text-shadow:0 0 3px #fff,0 0 3px #fff;";
      labelLayer.appendChild(element);
      labelData.push({ element, position });
    });

    const refs: SceneRefs = {
      renderer,
      camera,
      controls,
      threeScene,
      pointMeshes,
      segmentLines,
      faceMeshes,
      labelData,
      annotationGroup: new THREE.Group(),
      annotationLabels: [],
      labelLayer,
      sceneRadius,
      defaultCamera: {
        position: cameraPosition.clone(),
        target: cameraTarget.clone(),
      },
      pointRadius,
      disposed: false,
    };
    threeScene.add(refs.annotationGroup);
    refsRef.current = refs;

    /* 渲染循环：同步标签投影位置 */
    const projected = new THREE.Vector3();
    const animate = () => {
      if (refs.disposed) {
        return;
      }
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(threeScene, camera);
      [...labelData, ...refs.annotationLabels].forEach(({ element, position }) => {
        projected.copy(position).project(camera);
        const visible = projected.z < 1;
        element.style.display = visible ? "block" : "none";
        if (visible) {
          element.style.left = `${((projected.x + 1) / 2) * renderer.domElement.clientWidth}px`;
          element.style.top = `${((1 - projected.y) / 2) * renderer.domElement.clientHeight}px`;
        }
      });
    };
    animate();

    const handleResize = () => {
      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (!nextWidth || !nextHeight) {
        return;
      }
      const aspect = nextWidth / nextHeight;
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = aspect;
      } else {
        const halfHeight = sceneRadius * 1.4;
        camera.left = -halfHeight * aspect;
        camera.right = halfHeight * aspect;
        camera.top = halfHeight;
        camera.bottom = -halfHeight;
      }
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
        }
      });
      labelLayer.textContent = "";
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey, hasRenderableScene, resetCounter, cameraType]);

  /* ===== 高亮：根据 binding 更新材质，id 找不到时静默跳过 ===== */
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs || !scene) {
      return;
    }

    const highlightPoints = new Set(highlightBinding?.points ?? []);
    const highlightSegments = new Set(highlightBinding?.segments ?? []);
    const highlightFaces = new Set(highlightBinding?.faces ?? []);
    const showFaces = scene.style?.showFaces !== false;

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
      // 高亮时临时显示半透明面；否则恢复默认可见性
      mesh.visible = highlighted || (showFaces && face?.visible === true);
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.opacity = highlighted
        ? Math.max(face?.opacity ?? 0.18, 0.25)
        : (face?.opacity ?? scene.style?.faceOpacity ?? 0.18);
    });

    /* ---- 条件标注：角度弧线 / 长度标签 / 垂直符号 ---- */
    clearAnnotations(refs);

    if (highlightBinding && highlightAnnotation) {
      const pointPos = new Map<string, THREE.Vector3>();
      (scene.points ?? []).forEach((point) => {
        if (isVec3(point.position)) {
          pointPos.set(
            point.id,
            new THREE.Vector3(point.position[0], point.position[1], point.position[2]),
          );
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
  }, [highlightBinding, highlightAnnotation, scene, sceneKey, resetCounter, cameraType]);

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
    >
      <div ref={containerRef} className="absolute inset-0" />
      <div
        ref={labelLayerRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      {/* 悬浮工具栏：右上角，不占画布行 */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-[#e2e8f0] bg-white/90 text-xs font-medium shadow-sm backdrop-blur">
          <button
            type="button"
            onClick={() => setCameraType("orthographic")}
            className={
              cameraType === "orthographic"
                ? "bg-[#4f46e5] px-2.5 py-1.5 text-white"
                : "px-2.5 py-1.5 text-[#475569] transition-colors hover:text-[#4f46e5]"
            }
          >
            正交
          </button>
          <button
            type="button"
            onClick={() => setCameraType("perspective")}
            className={
              cameraType === "perspective"
                ? "bg-[#4f46e5] px-2.5 py-1.5 text-white"
                : "px-2.5 py-1.5 text-[#475569] transition-colors hover:text-[#4f46e5]"
            }
          >
            透视
          </button>
        </div>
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
        左键旋转 · 滚轮缩放 · 右键平移 · 点击空白取消高亮
      </div>
    </div>
  );
}
