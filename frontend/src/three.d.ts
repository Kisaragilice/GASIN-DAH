/**
 * Deklarasi minimal untuk Three.js r160 (vendor/three.module.min.js, di-impor
 * lewat alias esbuild `three`). Hanya API yang dipakai landing-scene.ts dan
 * viewer3d.ts yang dideklarasikan — cukup untuk typecheck strict tanpa
 * dependensi @types.
 */
declare module 'three' {
  export class Color {
    constructor(color?: number | string);
    set(value: number | string): this;
  }

  export class Vector2 {
    x: number;
    y: number;
    constructor(x?: number, y?: number);
    set(x: number, y: number): this;
  }

  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(value: Vector3): this;
  }

  export class Euler {
    x: number;
    y: number;
    z: number;
  }

  export class Object3D {
    name: string;
    position: Vector3;
    rotation: Euler;
    scale: Vector3;
    visible: boolean;
    add(...objects: Object3D[]): this;
    traverse(callback: (object: Object3D) => void): void;
  }

  export class Scene extends Object3D {
    background: Color | null;
  }

  export class Group extends Object3D {}

  export class BufferAttribute {
    constructor(array: ArrayLike<number>, itemSize: number);
  }

  export class Float32BufferAttribute extends BufferAttribute {}

  export class BufferGeometry {
    dispose(): void;
    setFromPoints(points: Vector3[]): this;
    setAttribute(name: string, attribute: BufferAttribute): this;
    computeVertexNormals(): this;
  }

  export class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number);
  }

  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number);
  }

  export class CircleGeometry extends BufferGeometry {
    constructor(radius?: number, segments?: number);
  }

  export class CylinderGeometry extends BufferGeometry {
    constructor(radiusTop?: number, radiusBottom?: number, height?: number, radialSegments?: number);
  }

  export class SphereGeometry extends BufferGeometry {
    constructor(radius?: number, widthSegments?: number, heightSegments?: number);
  }

  export class ConeGeometry extends BufferGeometry {
    constructor(radius?: number, height?: number, radialSegments?: number);
  }

  /** Geometri tepi dari shape 3D (dipakai untuk garis batas lahan). */
  export class EdgesGeometry extends BufferGeometry {
    constructor(geometry?: BufferGeometry, thresholdAngle?: number);
  }

  export class Material {
    dispose(): void;
  }

  export class MeshLambertMaterialParameters {
    color?: number | string;
    map?: Texture;
    transparent?: boolean;
    opacity?: number;
  }

  export class MeshLambertMaterial extends Material {
    constructor(parameters?: MeshLambertMaterialParameters);
  }

  export class MeshBasicMaterialParameters {
    color?: number | string;
    transparent?: boolean;
    opacity?: number;
    depthWrite?: boolean;
  }

  export class MeshBasicMaterial extends Material {
    constructor(parameters?: MeshBasicMaterialParameters);
  }

  export class MeshStandardMaterialParameters {
    color?: number | string;
    map?: Texture;
    roughness?: number;
    metalness?: number;
    emissive?: number | string;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    depthWrite?: boolean;
    flatShading?: boolean;
    side?: number;
  }

  export class MeshStandardMaterial extends Material {
    constructor(parameters?: MeshStandardMaterialParameters);
    color: Color;
    emissive: Color;
  }

  export class Mesh extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
    geometry: BufferGeometry;
    material: Material | Material[];
  }

  export class LineBasicMaterialParameters {
    color?: number | string;
    transparent?: boolean;
    opacity?: number;
  }

  export class LineBasicMaterial extends Material {
    constructor(parameters?: LineBasicMaterialParameters);
    opacity: number;
  }

  export class LineSegments extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
    material: Material | Material[];
  }

  export class Line extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
    geometry: BufferGeometry;
    material: Material | Material[];
  }

  /** Picker untuk hover/klik ruang (raycast dari koordinat NDC kamera). */
  export class Raycaster {
    constructor();
    setFromCamera(coords: Vector2, camera: PerspectiveCamera): void;
    intersectObjects(objects: Object3D[], recursive?: boolean): Array<{ object: Object3D; distance: number }>;
  }

  export class Texture {
    colorSpace?: string;
    wrapS: number;
    wrapT: number;
    repeat: Vector2;
    anisotropy: number;
    needsUpdate: boolean;
    dispose(): void;
  }

  export class CanvasTexture extends Texture {
    constructor(canvas: HTMLCanvasElement);
  }

  export class SpriteMaterial extends Material {
    constructor(parameters?: { map?: Texture; depthTest?: boolean; transparent?: boolean });
  }

  export class Sprite extends Object3D {
    constructor(material?: SpriteMaterial);
    material: SpriteMaterial;
  }

  export class PerspectiveCamera extends Object3D {
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    fov: number;
    aspect: number;
    updateProjectionMatrix(): void;
    lookAt(x: number, y: number, z: number): void;
  }

  export class HemisphereLight extends Object3D {
    constructor(skyColor?: number, groundColor?: number, intensity?: number);
  }

  export class AmbientLight extends Object3D {
    constructor(color?: number | string, intensity?: number);
  }

  export class DirectionalLight extends Object3D {
    constructor(color?: number, intensity?: number);
  }

  export class WebGLRenderer {
    constructor(parameters?: { canvas?: HTMLCanvasElement; antialias?: boolean; alpha?: boolean; preserveDrawingBuffer?: boolean; powerPreference?: string });
    domElement: HTMLCanvasElement;
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    render(scene: Scene, camera: PerspectiveCamera): void;
    dispose(): void;
    forceContextLoss(): void;
    outputColorSpace: string;
    toneMapping: number;
    toneMappingExposure: number;
  }

  export const SRGBColorSpace: string;
  export const RepeatWrapping: number;
  export const ACESFilmicToneMapping: number;
  export const DoubleSide: number;
  export const BackSide: number;
}
