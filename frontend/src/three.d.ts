/**
 * Deklarasi minimal untuk Three.js r160 (vendor/three.module.min.js, di-impor
 * lewat alias esbuild `three`). Hanya API yang dipakai viewer3d.ts yang
 * dideklarasikan — cukup untuk typecheck strict tanpa dependensi @types.
 */
declare module 'three' {
  export class Color {
    constructor(color?: number | string);
    set(value: number | string): this;
  }

  export class Vector3 {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): this;
  }

  export class Euler {
    x: number;
    y: number;
    z: number;
  }

  export class Object3D {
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

  export class BufferGeometry {
    dispose(): void;
  }

  export class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number);
  }

  export class CircleGeometry extends BufferGeometry {
    constructor(radius?: number, segments?: number);
  }

  /** Geometri tepi dari shape 3D (dipakai untuk garis batas lahan). */
  export class EdgesGeometry extends BufferGeometry {
    constructor(geometry?: BufferGeometry, thresholdAngle?: number);
  }

  export class Material {
    dispose(): void;
  }

  export class MeshLambertMaterialParameters {
    color?: number;
    transparent?: boolean;
    opacity?: number;
  }

  export class MeshLambertMaterial extends Material {
    constructor(parameters?: MeshLambertMaterialParameters);
  }

  export class Mesh extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
    geometry: BufferGeometry;
    material: Material | Material[];
  }

  export class LineBasicMaterialParameters {
    color?: number;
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

  export class Texture {
    colorSpace?: string;
    dispose(): void;
  }

  export class CanvasTexture extends Texture {
    constructor(canvas: HTMLCanvasElement);
  }

  export class SpriteMaterial extends Material {
    constructor(parameters?: { map?: Texture; depthTest?: boolean });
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

  export class DirectionalLight extends Object3D {
    constructor(color?: number, intensity?: number);
  }

  export class WebGLRenderer {
    constructor(parameters?: { canvas?: HTMLCanvasElement; antialias?: boolean; alpha?: boolean; powerPreference?: string });
    domElement: HTMLCanvasElement;
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    render(scene: Scene, camera: PerspectiveCamera): void;
    dispose(): void;
    forceContextLoss(): void;
    outputColorSpace: string;
  }

  export const SRGBColorSpace: string;
}