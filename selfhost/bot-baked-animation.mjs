// 只复用输入完全相同的 Anatomy 帧。指针、弹簧、形变和状态机仍由当前播放器推进。
export function poseKey(frame) {
  return JSON.stringify([frame.quat, frame.zoom, frame.offset, frame.squash, frame.squashAnchor, frame.eyes]);
}

export function frameLookup(shape, poses, models) {
  if (poses.length !== models.length) throw new Error("Incomplete baked frame table");
  const byRotation = new Map();
  for (const [index, model] of models.entries()) {
    const [rotation, key] = poses[index];
    if (!byRotation.has(rotation)) byRotation.set(rotation, new Map());
    if (model.mode === "sphere") {
      const { paths, area } = model;
      model.surfaceEyes = () => paths;
      model.materialArea = () => area;
    }
    byRotation.get(rotation).set(key, model);
  }
  return (frame) => {
    if (frame.morph || frame.glow || frame.bodies.length !== 1 ||
        frame.bodies[0].body !== shape || frame.bodies[0].weight !== 1) return;
    return byRotation.get(frame.quat[0])?.get(poseKey(frame));
  };
}
