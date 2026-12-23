import type { CharacterProfiles } from './assets/CharacterLoader';

/** 测试角色（应用层数据）。核心代码不认识这些名字，见 docs/CORE_ADMISSION.md */
export const MODELS = { 'pixiv 示例': 'pixiv-sample', 'Seed-san': 'seed-san', 'Alicia (VRM0)': 'alicia' };

export const PROFILES: CharacterProfiles = {
  VRM1_Constraint_Twist_Sample: { faceSdf: '/sdf/pixiv-sample.png' },
  'Seed-san': {
    faceSdf: '/sdf/seed-san.png',
    kinds: [[/\/hair$/, 'hair'], [/head.*\/body_bake$/, 'face'], [/\/arm_mat$/, 'metal']],
  },
};
