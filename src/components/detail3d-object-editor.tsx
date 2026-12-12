import { useEffect, useMemo, useRef, useState } from "react";
import { Edges, TransformControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { detail3dStyle } from "@/lib/level-detail-3d-mesh";
import { viewAxes, type DetailView, type EditableDetailMesh, type VertexOffset } from "@/lib/detail3d-edit";

export function Detail3dObjectScene({ meshes, selected, onSelect, isolated, vertexMode, vertexIds, onVertices, onMove, view, span, snapStep, marquee, wireframe }: {
  meshes: EditableDetailMesh[]; selected: string; onSelect: (id: string) => void;
  isolated: boolean; vertexMode: boolean; vertexIds: string[]; onVertices: (ids: string[]) => void;
  onMove: (delta: VertexOffset) => void; view: DetailView; span: number; snapStep: number; marquee: boolean; wireframe: boolean;
}) {
  const { gl, controls } = useThree();
  const [colors, setColors] = useState({ selection: "", vertex: "" });
  useEffect(() => {
    const swatch = document.createElement("span");
    swatch.className = "detail3d-selection-swatch";
    gl.domElement.parentElement?.append(swatch);
    const selection = getComputedStyle(swatch).color;
    swatch.className = "detail3d-vertex-swatch";
    const vertex = getComputedStyle(swatch).color;
    swatch.remove(); setColors({ selection, vertex });
  }, [gl]);
  const mesh = meshes.find(m => m.key === selected);
  const chosen = mesh?.vertices.filter(vertex => vertexIds.includes(vertex.id)) ?? [];
  const center = useMemo(() => {
    const p = new THREE.Vector3();
    chosen.forEach(vertex => p.add(vertex.position));
    return chosen.length ? p.divideScalar(chosen.length) : p;
  }, [mesh, vertexIds]);
  const handle = useMemo(() => new THREE.Group(), []);
  const dragging = useRef(false);
  const axes = viewAxes(view);
  useEffect(() => {
    if (!controls || !("enabled" in controls)) return;
    controls.enabled = !marquee;
    return () => { controls.enabled = true; };
  }, [controls, marquee]);
  return <>
    {meshes.filter(m => !isolated || m.key === selected || m.key.startsWith(`${selected}:`)).map(m => {
      const style = detail3dStyle(m.kind, m.color), active = m.key === selected;
      const edgeColor = active && colors.selection ? colors.selection : style.edges ?? style.color;
      return <mesh key={`${m.key}:${m.geometry.uuid}`} geometry={m.geometry} castShadow={!wireframe && style.opacity === undefined} receiveShadow={!wireframe}
        onClick={event => { if (!vertexMode && !dragging.current) { event.stopPropagation(); onSelect(m.key); } }}>
        {wireframe ? <>
          <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
          <Edges threshold={20} color={edgeColor} />
        </> : <>
          <meshStandardMaterial color={active && colors.selection ? colors.selection : style.color} roughness={m.kind === "glass" ? 0.1 : 0.75}
            transparent={style.opacity !== undefined} opacity={active ? 0.85 : style.opacity ?? 1} depthWrite={style.opacity === undefined} side={THREE.DoubleSide} />
          {style.edges && <Edges threshold={20} color={style.edges} />}
        </>}
      </mesh>;
    })}
    {vertexMode && mesh?.vertices.map(vertex => <mesh key={vertex.id} position={vertex.position} renderOrder={100}
      onPointerDown={event => {
        if (marquee || event.button !== 0) return;
        event.stopPropagation();
        onVertices(event.shiftKey || event.ctrlKey || event.metaKey
          ? vertexIds.includes(vertex.id) ? vertexIds.filter(id => id !== vertex.id) : [...vertexIds, vertex.id]
          : [vertex.id]);
      }}>
      <sphereGeometry args={[span * 0.008, 10, 8]} />
      <meshBasicMaterial color={vertexIds.includes(vertex.id) ? colors.selection : colors.vertex} depthTest={false} />
    </mesh>)}
    {vertexMode && chosen.length > 0 && !marquee && <>
      <primitive object={handle} position={center} />
      <TransformControls key={`${selected}:${center.toArray().join(":")}:${view}`} object={handle} mode="translate"
        translationSnap={snapStep} showX={axes.x} showY={axes.z} showZ={axes.y}
        onMouseDown={() => { dragging.current = true; }}
        onMouseUp={() => {
          if (!dragging.current) return;
          dragging.current = false;
          const delta = handle.position.clone().sub(center);
          onMove({ x: delta.x, y: delta.z, z: delta.y });
        }} />
    </>}
  </>;
}