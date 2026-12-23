import { useEffect, useMemo, useRef } from 'react';
import { formatColor, parseColor, type RGBA } from '../core/color';
import type { Id } from '../core/ids';
import type { Animation, BlendMode, SkeletonDoc, Skin } from '../core/model';
import { framesBesideParticles, lifeLimitFrames, particlesNeedBake, PARTICLE_PRESETS, type ParticleEmitter, type ParticlePreset, type ParticleSettings } from '../core/particles';
import { PARTICLE_SPRITES } from '../io/particle-sprites';
import { PickButton, useLatest, type BonePicker } from './BonePick';
import { CheckChip, NumField } from './compact';
import { IconButton } from './IconButton';
import { UiIcon } from './icons';

/** A change to an emitter. `image` is the name of an image of the project or of a built-in particle image. */
export interface ParticlePatch { settings?: Partial<ParticleSettings>; boneId?: Id; image?: string }

interface Props {
  doc: SkeletonDoc; emitter: ParticleEmitter | null; animation: Animation | null; time: number;
  /** The skin particles are baked with: it decides where the bones are. */
  skin: Skin;
  /** The images of the project, by name. */
  imageNames: readonly string[];
  picker: BonePicker;
  onChange(id: Id, patch: ParticlePatch): void;
  onRemove(id: Id): void;
  onSelectAnimation(id: Id): void;
  onSelectBone(id: Id): void;
}

const BLENDS: BlendMode[] = ['normal', 'additive', 'multiply', 'screen'];

/** A color that is committed when the color dialog closes, so that dragging in it is one step and not hundreds. */
function ColorField({ label, value, onCommit }: { label: string; value: RGBA; onCommit(color: RGBA): void }) {
  const ref = useRef<HTMLInputElement>(null), latest = useLatest({ value, onCommit });
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const commit = () => {
      const next = { ...parseColor(input.value.slice(1)), a: latest.current.value.a }, old = latest.current.value;
      if (next.r !== old.r || next.g !== old.g || next.b !== old.b) latest.current.onCommit(next);
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [latest]);
  return <input ref={ref} aria-label={label} title={label} type="color" defaultValue={`#${formatColor(value, false)}`} />;
}

export function ParticlePanel({ doc, emitter, animation, time, skin, imageNames, picker, onChange, onRemove, onSelectAnimation, onSelectBone }: Props) {
  // The animation got longer, or the bone of a trail moves another way: the keys of the particles are out of date.
  const stale = useMemo(() => emitter ? particlesNeedBake(doc, emitter.id, skin) : false, [doc, emitter?.id, skin]);
  if (!emitter) return <div className="property-empty"><strong>Chọn emitter trong cây để chỉnh.</strong>
    <p>Tạo mới: mở một animation, chọn xương phát hạt rồi bấm + ở mục Particles. Hạt được nướng thành xương, slot và key thường, nên file xuất ra chạy trong Spine 3.8 như mọi animation khác.</p></div>;
  const s = emitter.settings, id = emitter.id;
  const set = (settings: Partial<ParticleSettings>) => onChange(id, { settings });
  const num = (field: keyof ParticleSettings, label: string, name: string, options: { min?: number; max?: number; step?: string; title?: string } = {}) =>
    <NumField key={field} label={label} name={name} title={options.title ?? name} value={Math.round((s[field] as number) * 10000) / 10000}
      min={options.min} max={options.max} step={options.step ?? 'any'} onCommit={value => set({ [field]: value })} />;
  const chip = (field: 'loop' | 'round' | 'follow' | 'randomRotation' | 'align', label: string, name: string) =>
    <CheckChip key={field} label={label} name={name} checked={s[field]} onChange={checked => set({ [field]: checked })} />;
  const owner = doc.animations.find(item => item.id === emitter.animationId), bone = doc.bones.find(item => item.id === emitter.boneId);
  const rest = framesBesideParticles(doc, emitter), frame = Math.round(time * doc.fps), cut = lifeLimitFrames(s, doc.fps);
  const builtIn = Object.values(PARTICLE_SPRITES), builtInNames = new Set(builtIn.map(item => item.image));
  const applyPreset = (name: ParticlePreset) => {
    const preset = PARTICLE_PRESETS[name];
    onChange(id, { image: PARTICLE_SPRITES[preset.sprite].image,
      settings: { ...preset.settings, loopFrames: s.loopFrames, seed: s.seed, start: preset.settings.loop ? s.start : frame } });
  };
  return <div className="bone-properties particle-panel" data-emitter={emitter.name}>
    <div className="create-row">
      <strong className="list-name">{emitter.name}</strong>
      <small className="particle-owner">{owner ? `in ${owner.name}` : ''}</small>
      <IconButton icon="trash" label={`Delete particles ${emitter.name}`} onClick={() => onRemove(id)} />
    </div>
    {owner && animation?.id !== owner.id && <p className="panel-help particle-note">Hạt chỉ hiện trong animation “{owner.name}”.{' '}
      <button type="button" className="text-icon-btn" aria-label={`Show animation ${owner.name}`} onClick={() => onSelectAnimation(owner.id)}><UiIcon name="play" />Mở animation này</button></p>}
    {stale && <p className="panel-help particle-note particle-stale" role="status">Animation hoặc xương đã đổi sau lần nướng gần nhất, nên hạt chưa khớp.{' '}
      <button type="button" className="text-icon-btn" aria-label="Bake particles again" onClick={() => onChange(id, {})}><UiIcon name="replace" />Nướng lại</button></p>}
    <div className="prop-row"><span className="row-label">Preset</span>
      <select aria-label="Particle preset" title="Replace all settings with a ready-made effect" value="" onChange={e => { if (e.target.value) applyPreset(e.target.value as ParticlePreset); }}>
        <option value="">Apply a preset…</option>
        {(Object.keys(PARTICLE_PRESETS) as ParticlePreset[]).map(name => <option key={name} value={name}>{PARTICLE_PRESETS[name].label}</option>)}
      </select></div>
    <div className="prop-row"><span className="row-label">Image</span>
      <select aria-label="Particle image" title="The image every particle shows" value={emitter.image} onChange={e => onChange(id, { image: e.target.value })}>
        <optgroup label="Built-in">{builtIn.map(item => <option key={item.image} value={item.image}>{item.label}</option>)}</optgroup>
        <optgroup label="Project images">{imageNames.filter(name => !builtInNames.has(name)).map(name => <option key={name} value={name}>{name}</option>)}</optgroup>
      </select></div>
    <div className="prop-row"><span className="row-label">Bone</span>
      {bone && <button type="button" className="bone-chip" aria-label={`Select bone ${bone.name}`} title={`Select ${bone.name}`} onClick={() => onSelectBone(bone.id)}>{bone.name}</button>}
      <PickButton compact picker={picker} label="Pick the bone that emits" pick={{ key: `particles-${id}`, prompt: `Click the bone that emits ${emitter.name}`,
        exclude: [...emitter.boneIds, ...(emitter.holderId ? [emitter.holderId] : [])], onPick: boneId => onChange(id, { boneId }) }} />
    </div>
    <div className="chip-row">
      {chip('loop', 'Loop', 'Loop: particles are born all the time. Off: one burst')}
      {chip('follow', 'Follow bone', 'Follow bone: particles move with the bone. Off: they stay behind, as a trail')}
    </div>
    <div className="field-grid">
      {num('count', 'Count', 'Particle count', { min: 1, max: 300, step: '1' })}
      {s.loop ? num('loopFrames', 'Loop', 'Loop length', { min: 2, step: '1', title: 'Frames of one round. The round repeats over the animation' })
        : num('start', 'Start', 'Burst start', { title: 'The frame at which the burst starts', min: 0, step: '1' })}
      {!s.loop && num('emitFrames', 'Over', 'Burst duration', { min: 0, step: '1', title: 'Frames over which the burst is born. 0: all at once' })}
      {!s.loop && <button type="button" className="text-icon-btn particle-here" aria-label="Start at this frame" title="Let the burst start at the frame of the playhead"
        disabled={s.start === frame} onClick={() => set({ start: frame })}><UiIcon name="key" />At frame {frame}</button>}
      {num('lifeMin', 'Life', 'Shortest life', { min: 0.01, title: 'Shortest life in seconds' })}
      {num('lifeMax', 'to', 'Longest life', { min: 0.01, title: 'Longest life in seconds' })}
    </div>
    {cut !== null && <p className="panel-help particle-note" role="status" aria-label="Life is cut">Hạt không sống lâu hơn vòng lặp được, nên Life bị cắt còn {cut} frame. Tăng Loop hoặc giảm Life.</p>}
    {s.loop && rest > s.loopFrames && rest % s.loopFrames !== 0 && <p className="panel-help particle-note">Animation dài {rest} frame, không chia hết cho vòng {s.loopFrames} frame nên hạt sẽ đứng lại ở cuối.{' '}
      <button type="button" className="text-icon-btn" aria-label="Fit the loop to the animation" onClick={() => set({ loopFrames: rest })}>Đặt vòng = {rest}</button></p>}
    <details className="sub-details" open><summary>Emission</summary>
      <div className="field-grid">
        {num('areaWidth', 'Area W', 'Area width', { min: 0, title: 'Width of the area particles are born in' })}
        {num('areaHeight', 'Area H', 'Area height', { min: 0, title: 'Height of the area particles are born in' })}
        {num('angle', 'Angle', 'Direction', { title: 'Direction in degrees, counted from the x axis of the bone' })}
        {num('spread', 'Spread', 'Spread', { min: 0, max: 360, title: 'Width of the cone in degrees. 360: every direction' })}
        {num('speedMin', 'Speed', 'Slowest speed', { title: 'Slowest speed in pixels a second' })}
        {num('speedMax', 'to', 'Fastest speed', { title: 'Fastest speed in pixels a second' })}
        {num('gravityX', 'Grav X', 'Gravity x', { title: 'Pull to the right in pixels a second squared' })}
        {num('gravityY', 'Grav Y', 'Gravity y', { title: 'Pull upward in pixels a second squared. Negative falls' })}
      </div>
      <div className="chip-row">{chip('round', 'Round area', 'Round area: born inside an ellipse instead of a box')}</div>
    </details>
    <details className="sub-details" open><summary>Look</summary>
      <div className="field-grid">
        {num('scaleStart', 'Scale', 'Scale at birth', { min: 0 })}
        {num('scaleEnd', 'to', 'Scale at death', { min: 0 })}
        {num('spinMin', 'Spin', 'Slowest spin', { title: 'Slowest spin in degrees a second' })}
        {num('spinMax', 'to', 'Fastest spin', { title: 'Fastest spin in degrees a second' })}
        {num('sizeJitter', 'Vary', 'Size variation', { min: 0, max: 1, step: '0.05', title: 'Size variation. 0: all the same, 1: down to nothing' })}
        {num('seed', 'Seed', 'Seed', { step: '1', title: 'Seed: another number gives another random pattern' })}
      </div>
      <div className="chip-row">
        {chip('randomRotation', 'Random turn', 'Random turn: every particle starts at another angle')}
        {chip('align', 'Along path', 'Along path: the image points where the particle flies')}
        <IconButton icon="auto" label="New random pattern" onClick={() => set({ seed: Math.floor(Math.random() * 100000) })} />
      </div>
      <div className="prop-row color-row particle-colors"><span className="row-label">Color</span>
        <ColorField key={`start-${formatColor(s.colorStart, false)}`} label="Color at birth" value={s.colorStart} onCommit={colorStart => set({ colorStart })} />
        <NumField label="α" name="Alpha at birth" value={s.colorStart.a} min={0} max={1} step="0.05" onCommit={a => set({ colorStart: { ...s.colorStart, a: Math.max(0, Math.min(1, a)) } })} />
        <span className="row-label particle-to">to</span>
        <ColorField key={`end-${formatColor(s.colorEnd, false)}`} label="Color at death" value={s.colorEnd} onCommit={colorEnd => set({ colorEnd })} />
        <NumField label="α" name="Alpha at death" value={s.colorEnd.a} min={0} max={1} step="0.05" onCommit={a => set({ colorEnd: { ...s.colorEnd, a: Math.max(0, Math.min(1, a)) } })} />
      </div>
      <div className="field-grid">
        {num('fadeIn', 'Fade in', 'Fade in', { min: 0, max: 1, step: '0.05', title: 'Part of the life over which a particle appears' })}
        {num('fadeOut', 'Fade out', 'Fade out', { min: 0, max: 1, step: '0.05', title: 'Part of the life over which a particle disappears' })}
      </div>
      <div className="prop-row"><span className="row-label">Blend</span>
        <select aria-label="Particle blend" title="Blend mode. Additive glows" value={s.blend} onChange={e => set({ blend: e.target.value as BlendMode })}>
          {BLENDS.map(blend => <option key={blend} value={blend}>{blend}</option>)}
        </select></div>
    </details>
  </div>;
}
