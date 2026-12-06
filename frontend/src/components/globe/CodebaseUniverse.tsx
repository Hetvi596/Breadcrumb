"use client";
import { Billboard, Html, Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
type OrbitControlsImpl = { reset: () => void };
import { CODE_START_LON, makeCodeTexture, SHEET_LAT } from "./codeTexture";

export type CheckpointStatus = "ok" | "active" | "partial" | "miss" | "idle";
export interface Checkpoint { id: string; file: string; label: string; layer: string; status: CheckpointStatus; detail?: string }

const R = 2;
const STATUS_COLOR: Record<CheckpointStatus, string> = { ok: "#57b965", active: "#ffb52e", partial: "#ffb52e", miss: "#ef4444", idle: "#8c7b68" };

function dirOf(lon: number, lat: number): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon);
  return new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta));
}
const onSphere = (lon: number, lat: number, r = R) => dirOf(lon, lat).multiplyScalar(r);

/** Height of the globe's centre in the scene. */
const GLOBE_Y = 0.283;

/**
 * The trail's S-curve, as in the reference: rise, dip, deeper dip, rise to the end. It is drawn twice, half a turn
 * apart, and joined into one loop, so the same data path can be read from every side of the globe.
 */
const TRAIL_CTRL: Array<[number, number]> = [[-64, -9], [-34, 13], [-2, 4], [32, -14], [62, 2]];
function trailCurve() {
  const loop = [...TRAIL_CTRL, ...TRAIL_CTRL.map(([lo, la]): [number, number] => [lo + 180, la])];
  return new THREE.CatmullRomCurve3(loop.map(([lo, la]) => dirOf(lo, la)), true, "centripetal");
}
/** t 0..1 runs along the data path; 1..1.25 is the stretch that joins it to the copy on the far side. */
const onTrail = (curve: THREE.CatmullRomCurve3, t: number, lift = 1.018) => curve.getPoint(t * 0.4).normalize().multiplyScalar(R * lift);

const centre = new THREE.Vector3(0, GLOBE_Y, 0);
/** True when a point on the globe's surface faces the camera. */
function facesCamera(obj: THREE.Object3D, camera: THREE.Camera) {
  const p = obj.getWorldPosition(new THREE.Vector3());
  return p.clone().sub(centre).normalize().dot(camera.position.clone().sub(p).normalize()) > 0.04;
}

const sphereVert = `varying vec3 vN; varying vec3 vV; void main(){ vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`;
/** Glass body: dark ember core, warming to orange and a hot gold rim; the lower half picks up light from the rings. */
const sphereFrag = `uniform float uReveal; varying vec3 vN; varying vec3 vV;
void main(){ float f=1.0-clamp(dot(vN,vV),0.0,1.0);
 vec3 core=vec3(0.13,0.05,0.012); vec3 mid=vec3(0.42,0.16,0.025); vec3 hot=vec3(0.95,0.55,0.16);
 vec3 col=mix(core,mid,smoothstep(0.1,0.92,f)); col=mix(col,hot,smoothstep(0.8,1.0,f));
 col+=vec3(0.40,0.15,0.02)*smoothstep(-0.2,-0.95,vN.y)*0.5;
 col+=vec3(0.18,0.09,0.02)*smoothstep(0.2,0.9,vN.y)*0.4;
 gl_FragColor=vec4(col*uReveal, 0.96); }`;
const codeVert = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv=uv; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`;
const codeFrag = `uniform sampler2D uMap; uniform float uReveal; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vec4 c=texture2D(uMap, vUv); float facing=clamp(dot(vN,vV),0.0,1.0);
 gl_FragColor=vec4(c.rgb, c.a*smoothstep(0.12,0.55,facing)*uReveal); }`;

const glowVert = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
/** Procedural round glow: hot white core fading to amber and exactly zero at the edge, added on top (never covers what is behind). */
const spriteVert = `varying vec2 vUv; varying float vFront;
void main(){ vUv=uv; vec3 c=(modelMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;
 vFront=smoothstep(-0.04,0.12,dot(normalize(c-vec3(0.0,${GLOBE_Y.toFixed(3)},0.0)),normalize(cameraPosition-c)));
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const glowFrag = `uniform float uOpacity; varying vec2 vUv; varying float vFront;
void main(){ float d=length(vUv-0.5)*2.0; if(d>=1.0) discard;
 float halo=pow(1.0-d,2.4); float core=smoothstep(0.34,0.0,d);
 vec3 col=vec3(1.0,0.62,0.18)*halo*0.75+vec3(1.0,0.96,0.86)*core;
 gl_FragColor=vec4(col*uOpacity*vFront,0.0); }`;

function GlowSprite({ size, opacity = 1, renderOrder = 5 }: { size: number; opacity?: number; renderOrder?: number }) {
  const uniforms = useMemo(() => ({ uOpacity: { value: opacity } }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { uniforms.uOpacity.value = opacity; }, [opacity, uniforms]);
  return (
    <mesh renderOrder={renderOrder}><planeGeometry args={[size, size]} />
      <shaderMaterial vertexShader={spriteVert} fragmentShader={glowFrag} uniforms={uniforms} {...LIGHT} depthTest={false} /></mesh>
  );
}

/** Light-only blending: adds colour and never touches alpha, so glows can't hide anything behind them. */
const LIGHT = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
/** Same, for plain materials whose opacity should scale the light they add. */
const LIGHT_A = { ...LIGHT, blendSrc: THREE.SrcAlphaFactor } as const;
const haloFrag = `uniform float uOpacity; uniform float uK; varying vec2 vUv;
void main(){ float d=length(vUv-0.5)*2.0; if(d>=1.0) discard; float x=d-uK;
 float a = x<0.0 ? smoothstep(-0.035,0.0,x)*0.85 : 0.85*exp(-x*32.0)+0.16*exp(-x*7.0);
 a*=smoothstep(1.0,0.9,d);
 vec3 col=mix(vec3(1.0,0.55,0.14),vec3(1.0,0.82,0.48),exp(-abs(x)*40.0));
 gl_FragColor=vec4(col*a*uOpacity,0.0); }`;
const poolFrag = `uniform float uOpacity; varying vec2 vUv;
void main(){ float d=length(vUv-0.5)*2.0; if(d>=1.0) discard; float a=pow(1.0-d,2.2);
 vec3 col=mix(vec3(1.0,0.5,0.1),vec3(1.0,0.8,0.45),pow(1.0-d,4.0));
 gl_FragColor=vec4(col*a*0.75*uOpacity,0.0); }`;

function useReveal(delay: number, duration: number, skip: boolean) {
  const start = useRef<number | null>(null);
  return (t: number) => {
    if (skip) return 1;
    if (start.current === null) start.current = t;
    return THREE.MathUtils.clamp((t - start.current - delay) / duration, 0, 1);
  };
}

function Body({ skip }: { skip: boolean }) {
  const uniforms = useMemo(() => ({ uReveal: { value: 0 } }), []);
  const reveal = useReveal(0, 1.1, skip);
  useFrame(({ clock }) => { uniforms.uReveal.value = reveal(clock.elapsedTime); });
  return <mesh renderOrder={0}><sphereGeometry args={[R, 64, 48]} /><shaderMaterial vertexShader={sphereVert} fragmentShader={sphereFrag} uniforms={uniforms} transparent /></mesh>;
}

function GridLines({ skip }: { skip: boolean }) {
  const mat = useRef<THREE.LineBasicMaterial>(null);
  const reveal = useReveal(0.5, 1.2, skip);
  const geo = useMemo(() => {
    const pts: number[] = [];
    const push = (a: THREE.Vector3, b: THREE.Vector3) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let lat = -75; lat <= 75; lat += 15) for (let lon = 0; lon < 360; lon += 8) push(onSphere(lon, lat, R * 1.002), onSphere(lon + 8, lat, R * 1.002));
    for (let lon = 0; lon < 180; lon += 15) for (let lat = -90; lat < 270; lat += 8) push(onSphere(lon, lat, R * 1.002), onSphere(lon, lat + 8, R * 1.002));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  useFrame(({ clock }) => { if (mat.current) mat.current.opacity = 0.16 * reveal(clock.elapsedTime); });
  return <lineSegments geometry={geo}><lineBasicMaterial ref={mat} color="#ffb52e" opacity={0} {...LIGHT_A} /></lineSegments>;
}

/** Real source code wrapped all the way round the globe. */
function CodeSheet({ snippets, skip }: { snippets: Array<{ file: string; code: string }>; skip: boolean }) {
  const tex = useMemo(() => makeCodeTexture(snippets), [snippets]);
  useEffect(() => () => tex.dispose(), [tex]);
  const uniforms = useMemo(() => ({ uMap: { value: tex }, uReveal: { value: 0 } }), [tex]);
  const reveal = useReveal(1.0, 1.4, skip);
  useFrame(({ clock }) => { uniforms.uReveal.value = reveal(clock.elapsedTime); });
  const lat = THREE.MathUtils.degToRad(SHEET_LAT), start = Math.PI / 2 + THREE.MathUtils.degToRad(CODE_START_LON);
  return (
    <mesh renderOrder={2}>
      <sphereGeometry args={[R * 1.006, 96, 48, start, Math.PI * 2, Math.PI / 2 - lat / 2, lat]} />
      <shaderMaterial key={tex.uuid} vertexShader={codeVert} fragmentShader={codeFrag} uniforms={uniforms} transparent depthWrite={false} />
    </mesh>
  );
}

/** Hot gold edge plus a wide bloom halo around the sphere. */
function Rim({ skip }: { skip: boolean }) {
  const edge = useRef<THREE.MeshBasicMaterial>(null);
  const halo = useMemo(() => ({ uOpacity: { value: 0 }, uK: { value: 0.62 } }), []);
  const reveal = useReveal(0, 1.0, skip);
  const k = 0.62; // fraction of the sprite's radius where the sphere edge sits
  useFrame(({ clock }) => {
    const r = reveal(clock.elapsedTime);
    if (edge.current) edge.current.opacity = 0.8 * r;
    halo.uOpacity.value = r;
  });
  return (
    <Billboard>
      <mesh renderOrder={3}><planeGeometry args={[(R * 2) / k, (R * 2) / k]} /><shaderMaterial vertexShader={glowVert} fragmentShader={haloFrag} uniforms={halo} {...LIGHT} depthTest={false} /></mesh>
      <mesh renderOrder={3}><ringGeometry args={[R * 0.993, R * 1.008, 96]} /><meshBasicMaterial ref={edge} color="#ffd98a" opacity={0} {...LIGHT_A} depthTest={false} /></mesh>
    </Billboard>
  );
}

/** Flat glowing rings the globe sits on, with a pool of light beneath it. */
function BaseRings({ skip, still }: { skip: boolean; still: boolean }) {
  const mats = useRef<THREE.MeshBasicMaterial[]>([]);
  const pool = useMemo(() => ({ uOpacity: { value: 0 } }), []);
  const reveal = useReveal(0.2, 1.2, skip);
  // [inner, outer, opacity]: crisp lines with a soft band around each
  const rings: Array<[number, number, number]> = [
    [1.5, 1.535, 0.75], [1.4, 1.64, 0.1],
    [2.1, 2.135, 0.7], [2.0, 2.24, 0.09],
    [2.7, 2.73, 0.6], [2.6, 2.84, 0.07],
  ];
  const turn = useRef<THREE.Group>(null);
  useFrame(({ clock, camera }) => {
    if (turn.current) turn.current.rotation.y = Math.atan2(camera.position.x, camera.position.z);
    const r = reveal(clock.elapsedTime);
    mats.current.forEach((m, i) => { if (m) m.opacity = rings[i][2] * r * (still ? 1 : 0.88 + 0.12 * Math.sin(clock.elapsedTime * 0.9 + i)); });
    pool.uOpacity.value = 0.55 * r;
  });
  return (
    <group ref={turn}>
    <group position={[0, -R * 0.93, 0]} rotation={[-Math.PI / 2 - 0.26, 0, 0]}>
      <mesh position={[0, 0, -0.01]} renderOrder={1}><planeGeometry args={[3.6, 3.6]} /><shaderMaterial vertexShader={glowVert} fragmentShader={poolFrag} uniforms={pool} {...LIGHT} /></mesh>
      {rings.map(([a, b], i) => (
        <mesh key={i} renderOrder={1}><ringGeometry args={[a, b, 96]} />
          <meshBasicMaterial ref={(m) => { if (m) mats.current[i] = m; }} color={i % 2 ? "#ff9a1f" : "#ffc45a"} opacity={0} {...LIGHT_A} side={THREE.DoubleSide} /></mesh>
      ))}
    </group>
    </group>
  );
}

function Trail({ curve, reachT, skip, playKey, still, pulses }: { curve: THREE.CatmullRomCurve3; reachT: number; skip: boolean; playKey: number; still: boolean; pulses: React.MutableRefObject<THREE.Vector3[]> }) {
  const reached = useMemo(() => Array.from({ length: 140 }, (_, i) => onTrail(curve, (i / 139) * reachT)), [curve, reachT]);
  const cold = useMemo(() => (reachT >= 0.999 ? [] : Array.from({ length: 60 }, (_, i) => onTrail(curve, reachT + (i / 59) * (1 - reachT)))), [curve, reachT]);
  const link = useMemo(() => Array.from({ length: 50 }, (_, i) => onTrail(curve, 1 + (i / 49) * 0.25)), [curve]);
  const lineRef = useRef<THREE.Object3D & { geometry: THREE.InstancedBufferGeometry }>(null);
  const glowRef = useRef<THREE.Object3D & { geometry: THREE.InstancedBufferGeometry }>(null);
  const parts = [useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const start = useRef<number | null>(null);
  useEffect(() => { start.current = null; }, [playKey]);
  useFrame(({ clock }) => {
    if (start.current === null) start.current = clock.elapsedTime + (skip ? -10 : 0);
    const t = clock.elapsedTime - start.current - (skip ? 0 : 1.8);
    const prog = THREE.MathUtils.clamp(t / 2.2, 0, 1);
    for (const ref of [lineRef, glowRef]) {
      const g = ref.current?.geometry;
      if (g) g.instanceCount = Math.max(0, Math.floor(prog * (reached.length - 1)));
    }
    const list: THREE.Vector3[] = [];
    parts.forEach((ref, k) => {
      if (!ref.current) return;
      const loop = still ? 1 : ((clock.elapsedTime * 0.14 + k / 3) % 1);
      const f = prog < 1 ? (k === 0 ? prog : -1) : loop;
      ref.current.visible = f >= 0 && prog > 0;
      if (f < 0) return;
      const p = reached[Math.min(reached.length - 1, Math.floor(f * (reached.length - 1)))];
      ref.current.position.copy(p);
      list.push(p);
    });
    pulses.current = list;
  });
  return (
    <>
      <Line ref={glowRef as never} points={reached} color="#9a5f16" lineWidth={8} depthWrite={false} transparent renderOrder={4} />
      <Line ref={lineRef as never} points={reached} color="#ffcf62" lineWidth={4} transparent opacity={1} depthWrite={false} renderOrder={5} />
      <Line points={link} color="#c9862a" lineWidth={2.6} transparent depthWrite={false} renderOrder={4} />
      {cold.length > 1 && <Line points={cold} color="#e0992f" lineWidth={2.6} dashed dashSize={0.07} gapSize={0.05} transparent depthWrite={false} renderOrder={4} />}
      {parts.map((ref, k) => (
        <group key={k} ref={ref} visible={false}>
          <Billboard><GlowSprite size={0.3} /></Billboard>
        </group>
      ))}
    </>
  );
}

function CheckpointNode({ cp, pos, dim, onSelect, selected, pulses, still, beyond, primaryMiss }: { cp: Checkpoint; pos: THREE.Vector3; dim: boolean; onSelect?: (c: Checkpoint) => void; selected: boolean; pulses: React.MutableRefObject<THREE.Vector3[]>; still: boolean; beyond: boolean; primaryMiss: boolean }) {
  const [hover, setHover] = useState(false);
  const flare = useRef<THREE.Group>(null);
  const ripple = useRef<THREE.Mesh>(null);
  const root = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const front = useRef(true);
  useFrame(({ clock, camera }) => {
    if (root.current) front.current = facesCamera(root.current, camera);
    if (rings.current) rings.current.visible = front.current;
    if (marker.current) marker.current.style.opacity = front.current ? "1" : "0";
    if (tip.current) tip.current.style.opacity = front.current ? "1" : "0";
    if (flare.current) {
      const near = pulses.current.reduce((m, p) => Math.min(m, p.distanceTo(pos)), 9);
      const lit = THREE.MathUtils.clamp(1 - near / 0.35, 0, 1);
      flare.current.scale.setScalar(1 + lit * 0.5);
    }
    if (ripple.current) {
      const t = still ? 0.4 : (clock.elapsedTime % 2.4) / 2.4;
      ripple.current.scale.setScalar(1 + t * 0.7);
      (ripple.current.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - t);
    }
  });
  const color = STATUS_COLOR[cp.status];
  const big = hover || selected ? 1.35 : 1;
  const faded = dim || beyond;
  return (
    <group ref={root} position={pos}>
      <Billboard>
        {cp.status !== "miss" && (
          <group ref={flare} scale={big * (faded ? 0.55 : 1)}><GlowSprite size={0.5} opacity={faded ? 0.35 : 1} renderOrder={6} /></group>
        )}
        <group ref={rings}>
        {cp.status === "miss" && !primaryMiss && (
          <mesh renderOrder={6}><ringGeometry args={[0.07, 0.1, 32]} /><meshBasicMaterial color="#ef4444" transparent opacity={dim ? 0.3 : 0.75} depthWrite={false} depthTest={false} /></mesh>
        )}
        {primaryMiss && !dim && <mesh ref={ripple} renderOrder={6}><ringGeometry args={[0.2, 0.225, 48]} /><meshBasicMaterial color="#ef4444" transparent opacity={0.6} depthWrite={false} depthTest={false} /></mesh>}
        </group>
      </Billboard>
      <mesh visible={false}
        onPointerOver={(e) => { if (!front.current) return; e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
        onClick={(e) => { if (!front.current) return; e.stopPropagation(); onSelect?.(cp); }}>
        <sphereGeometry args={[0.16, 12, 12]} />
      </mesh>
      {primaryMiss && (
        <Html center position={[0, 0, 0]} style={{ pointerEvents: "none", opacity: dim ? 0.4 : 1 }}>
          <span ref={marker} className="grid h-8 w-8 place-items-center rounded-full border-[2.5px] border-white bg-[#e5322f] text-[15px] font-bold leading-none text-white shadow-[0_0_18px_4px_rgb(239_68_68/0.75)]">✕</span>
        </Html>
      )}
      {(hover || selected) && (
        <Html position={[0.18, 0.18, 0]} style={{ pointerEvents: "none" }} zIndexRange={[30, 0]}>
          <div ref={tip} className="w-56 rounded-xl border border-amber/50 bg-obsidian/95 px-3 py-2 text-left shadow-[0_0_24px_-8px_#ffb52e]">
            <p className="code-mono text-[12px] text-ivory">{cp.file}</p>
            <p className="font-cond text-[12px] text-mute">{cp.label} · {cp.layer}</p>
            {cp.detail && <p className="mt-1 text-[12px]" style={{ color }}>{cp.detail}</p>}
          </div>
        </Html>
      )}
    </group>
  );
}

/** Pull the camera back on narrow canvases so the whole globe and its rings stay in frame. */
function CameraFit() {
  const { camera, size } = useThree();
  useEffect(() => {
    const k = Math.max(1, 1.05 / (size.width / size.height));
    camera.position.set(0, 1.445 * k, 7.505 * k);
    camera.lookAt(0, 0, 0);
  }, [camera, size.width, size.height]);
  return null;
}

function Scene(props: UniverseProps & { skip: boolean; still: boolean; controls: React.RefObject<OrbitControlsImpl | null> }) {
  const { checkpoints, snippets, highlightLayer, onSelect, selectedId, playKey = 0, skip, still, controls } = props;
  const globe = useRef<THREE.Group>(null);
  const pulsesA = useRef<THREE.Vector3[]>([]);
  const pulsesB = useRef<THREE.Vector3[]>([]);
  const curve = useMemo(() => trailCurve(), []);
  const n = checkpoints.length;
  const tOf = (i: number) => (n <= 1 ? 0.5 : i / (n - 1));
  const pts = useMemo(() => checkpoints.map((_, i) => onTrail(curve, n <= 1 ? 0.5 : i / (n - 1), 1.022)), [checkpoints, curve, n]);
  // The trail runs until the first file the agent never reached (the red marker), as in the reference.
  const firstMiss = checkpoints.findIndex((c) => c.status === "miss" || c.status === "idle");
  const reachIdx = firstMiss === -1 ? n - 1 : firstMiss;
  const reachT = tOf(reachIdx);
  const primaryMissIdx = checkpoints.findIndex((c) => c.status === "miss");
  useFrame(({ clock }) => {
    if (globe.current && !still) globe.current.rotation.y = Math.sin(clock.elapsedTime * 0.12) * 0.12;
  });
  return (
    <>
    <CameraFit />
    <group position={[0, GLOBE_Y, 0]}>
      <BaseRings skip={skip} still={still} />
      <group ref={globe}>
        <Body skip={skip} />
        <GridLines skip={skip} />
        <CodeSheet snippets={snippets} skip={skip} />
        {[pulsesA, pulsesB].map((pulses, side) => (
          <group key={side} rotation={[0, side * Math.PI, 0]}>
            {n > 1 && <Trail curve={curve} reachT={reachT} skip={skip} playKey={playKey} still={still} pulses={pulses} />}
            {checkpoints.map((cp, i) => (
              <CheckpointNode key={cp.id} cp={cp} pos={pts[i]} dim={!!highlightLayer && cp.layer !== highlightLayer} onSelect={onSelect} selected={selectedId === cp.id}
                pulses={pulses} still={still} beyond={i > reachIdx} primaryMiss={i === primaryMissIdx} />
            ))}
          </group>
        ))}
      </group>
      <Rim skip={skip} />
      </group>
      <OrbitControls ref={controls as never} enablePan={false} enableZoom={false} rotateSpeed={0.55} minPolarAngle={Math.PI * 0.3} maxPolarAngle={Math.PI * 0.62} enableDamping target={[0, 0, 0]} />
    </>
  );
}

/** Draw at most 30 frames per second, and only while the globe is on screen. */
function RenderScheduler({ active }: { active: boolean }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      if (now - last >= 1000 / 30) {
        last = now;
        invalidate();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, invalidate]);
  return null;
}

export interface UniverseProps {
  checkpoints: Checkpoint[];
  snippets: Array<{ file: string; code: string }>;
  highlightLayer?: string | null;
  onSelect?: (c: Checkpoint) => void;
  selectedId?: string | null;
  playKey?: number;
  skipIntro?: boolean;
}

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

export default function CodebaseUniverse(props: UniverseProps) {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  const [visible, setVisible] = useState(true);
  const [gl, setGl] = useState<boolean | null>(null);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    setGl(webglAvailable());
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onVis = () => setHidden(document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    if (!container.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.01 });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [gl]);
  if (gl === null) return null;
  if (!gl) return <FlatUniverse {...props} />;
  return (
    <div ref={container} className="relative h-full w-full">
      <Canvas resize={{ offsetSize: true }} camera={{ position: [0, 1.445, 7.505], fov: 40 }} dpr={[1, 1.25]} frameloop="demand" gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        aria-label="Interactive 3D map of the selected data path" role="img">
        <RenderScheduler active={!hidden && visible && !reduced} />
        <Scene {...props} skip={!!props.skipIntro || reduced} still={reduced} controls={controls} />
      </Canvas>
      <button onClick={() => controls.current?.reset()} aria-label="Reset globe view"
        className="absolute bottom-12 right-6 grid h-8 w-8 place-items-center rounded-full border border-line bg-obsidian/70 text-champagne hover:border-amber hover:text-amber">
        <RotateCcw size={15} />
      </button>
    </div>
  );
}

/** Non-WebGL fallback: the same checkpoints and statuses, drawn flat. */
function FlatUniverse({ checkpoints, onSelect }: UniverseProps) {
  const n = checkpoints.length;
  return (
    <svg viewBox="0 0 400 400" className="h-full w-full" role="img" aria-label="Data path (2D fallback, WebGL unavailable)">
      <circle cx="200" cy="200" r="150" fill="#1a1008" stroke="#ffb52e" strokeOpacity="0.8" />
      {checkpoints.map((cp, i) => {
        const t = n === 1 ? 0.5 : i / (n - 1);
        const x = 90 + 220 * t, y = 200 + 60 * Math.sin(t * Math.PI * 1.6 - 0.4);
        return (
          <g key={cp.id} onClick={() => onSelect?.(cp)} className="cursor-pointer">
            <circle cx={x} cy={y} r="9" fill="#0d0a07" stroke={STATUS_COLOR[cp.status]} strokeWidth="3" />
            <text x={x} y={y + 24} textAnchor="middle" fontSize="10" fill="#afa396">{cp.file.split("/").pop()}</text>
          </g>
        );
      })}
    </svg>
  );
}
