// 화면에 보낼 모양으로 데모 정보를 줄입니다.
export function summary(d) {
  return {
    id: d.id,
    title: d.plan?.title || d.title,
    status: d.status,
    url: d.url || null,
    screens: d.plan?.screens?.length || 0,
    createdAt: d.createdAt,
  };
}

export function detail(d, prog, screens = {}) {
  const plan = d.plan
    ? {
        title: d.plan.title,
        summary: d.plan.summary,
        scenes: d.plan.scenes,
        personas: d.plan.personas,
        screens: d.plan.screens.map((s) => ({ id: s.id, title: s.title, device: s.device, scene: s.scene, persona: s.persona, desc: s.desc, drawn: Boolean(screens[s.id]) })),
      }
    : null;
  const files = d.files || [];
  return {
    id: d.id,
    title: plan?.title || d.title,
    request: d.request,
    files: { total: files.length, pdf: files.filter((f) => f.type === 'application/pdf').length, image: files.filter((f) => f.type.startsWith('image/')).length, names: files.map((f) => f.name) },
    status: d.status,
    stage: d.stage,
    mode: d.mode,
    fixNote: d.fixNote,
    plan,
    progress: prog,
    current: d.current || null,
    project: d.project || null,
    slug: d.plan?.slug || null,
    url: d.url || null,
    checks: d.versions?.at(-1)?.checks || [],
    newValues: d.versions?.at(-1)?.newValues || [],
    versions: (d.versions || []).map((v) => ({ n: v.n, note: v.note, url: v.url, at: v.at })),
    currentVersion: d.currentVersion || null,
    error: d.error || null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}
