import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { poseKey } from "./bot-baked-animation.mjs";

const compress = promisify(gzip);

// 与设置预览、图鉴、工作图标、启动画面和会话桌宠使用的逻辑画布对应。
export const frameSizes = [20, 72, 96, 128, 144, 300, 320];

export async function prepareBotFrames(directory, player, recipes, outlines) {
  const config = player.makeConfig(recipes);
  const poses = new Map();
  function keep(frame) {
    if (!frame.morph && !frame.glow) poses.set(poseKey(frame), frame);
  }
  const rest = player.createRuntime(config);
  player.createStateMachine(config, rest, "idle", { isResting: true });
  rest.pause();
  rest.seek(0);
  for (let i = 0; i < 60; i++) rest.advance(0.1);
  keep(rest.frame());
  keep({ ...rest.frame(), quat: [1, 0, 0, 0] });

  // 收录轨道的起始帧、运动中的参考帧与连续保持的姿态。命中取决于原始输入，与采样时间无关。
  for (const clip of recipes.clips) {
    const runtime = player.createRuntime(config);
    const machine = player.createStateMachine(config, runtime, `clip:${clip.name}`, { firstPhase: 0 });
    let previous;
    for (let tick = 0; tick < Math.ceil(clip.duration * 60); tick++) {
      const frame = runtime.frame();
      const key = poseKey(frame);
      if (tick === 0 || tick === 30 || key === previous) keep(frame);
      previous = key;
      machine.advance(1 / 60);
      runtime.advance(1 / 60);
    }
  }

  await mkdir(directory, { recursive: true });
  const index = Array.from(poses, ([key, frame]) => [frame.quat[0], key]);
  await writeFile(join(directory, "poses.json"), JSON.stringify(index));
  const theme = { inkPaint: "currentColor", spotPaint: "currentColor", cutout: true };
  const morphs = player.makeMorphGenerators(config), trail = player.makeTrail(config);
  for (const shape of recipes.shapes.names) {
    const target = join(directory, shape);
    await mkdir(target, { recursive: true });
    for (const size of frameSizes) {
      const models = Array.from(poses.values(), (pose) => {
        const frame = { ...pose, body: shape, bodies: [{ body: shape, weight: 1 }] };
        const model = player.buildModel(frame, theme, size, config, morphs, trail, () => {}, outlines[shape]);
        if (model.mode === "sphere") {
          model.paths = model.surfaceEyes();
          model.area = model.materialArea();
        }
        return model;
      });
      await writeFile(join(target, `${size}.frames`), await compress(JSON.stringify(models)));
    }
  }
  console.log(`Baked ${poses.size} exact Anatomy poses for ${recipes.shapes.names.length} shapes.`);
}
