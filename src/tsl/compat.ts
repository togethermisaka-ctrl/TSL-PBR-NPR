/**
 * 隔离层：所有易变的 three.js TSL API 只从这里出口。升级 three 时只改这个文件。
 *
 * TSL 节点在这里统一放宽为 any：@types/three 的节点泛型在链式 swizzle / 运算上
 * 不完整，逐处断言只会制造噪音。图是否正确由 tests/gpu 的真实编译来保证。
 */
import * as TSL from 'three/tsl';
import { PhysicalLightingModel as _PhysicalLightingModel } from 'three/webgpu';
import { bloom as _bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa as _fxaa } from 'three/addons/tsl/display/FXAANode.js';

export type N = any;
const T = TSL as any;

export const {
  Fn, If, uniform, uniformArray, attribute, texture, property, select, varying,
  float, int, vec2, vec3, vec4, mat3,
  abs, acos, asin, atan, clamp, cross, dot, exp, floor, fract, fwidth, length, max, min, mix,
  normalize, pow, refract, saturate, sign, smoothstep, sqrt, step, luminance, floatBitsToUint,
  uv, screenUV, screenSize,
  positionLocal, positionView, positionWorld, positionViewDirection,
  normalLocal, normalView, tangentLocal, tangentGeometry, tangentView, bitangentView,
  modelViewMatrix, modelWorldMatrix, cameraProjectionMatrix, cameraViewMatrix, cameraNear, cameraFar,
  diffuseColor, diffuseContribution, roughness, metalness, output, emissive,
  packNormalToRGB: directionToColor, unpackRGBToNormal: colorToDirection, perspectiveDepthToViewZ, normalMap,
  mrt, renderOutput,
  // PBR 扩展：清漆 / 透射
  clearcoat, clearcoatNormalView, cameraPosition, normalWorld, log2, textureBicubicLevel,
  textureLevel, frontFacing, faceDirection,
  ior, thickness, transmission, attenuationColor, attenuationDistance, specularColorBlended, specularF90,
} = T as Record<string, N>;

/** bloom 是位置参数：(input, strength, radius, threshold) */
export const bloom = _bloom as unknown as (n: N, strength: number, radius: number, threshold: number) => N;
export const fxaa = _fxaa as unknown as (n: N) => N;
export const PhysicalLightingModel = _PhysicalLightingModel as unknown as new (...a: boolean[]) => any;
