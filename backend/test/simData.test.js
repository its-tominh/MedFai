// Kiểm tra dữ liệu và phép tính của tab Mô phỏng: khóa mô hình, đường mạch máu, nguồn, và lực so với bài mẫu có đáp án.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../frontend/${path}`, import.meta.url));
const json = (name) => JSON.parse(read(`data/${name}.json`));
const { DISC_LIMIT_N, fillFrames, forcesOf, poseAt } = await import(`data:text/javascript,${encodeURIComponent(read('js/simPhysics.js'))}`);
const { motions, sources } = json('sim-forces');
const blood = json('sim-blood');
const paths = json('sim-paths');
const baseOf = (key) => key.replace(/_[lr]$/, '');

// Cơ thể gồm hai tệp: body-* và more-* (các cơ bổ sung).
function meshKeys(file) {
  return new Set([file, file.replace('body-', 'more-')].flatMap((name) => {
    const bytes = read(`models/${name}.glb`);
    const { nodes } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    return nodes.map((node) => node.name);
  }));
}
const MODELS = ['body-male', 'body-male-lite', 'body-female', 'body-female-lite'].map((name) => [name, meshKeys(name)]);

// Lực lớn nhất trong một chu kỳ, người 65 kg cao 1,73 m.
function peak(motionId, variantId, key, extra = {}) {
  const motion = motions.find((m) => m.id === motionId);
  const variant = motion.variants.find((v) => v.id === variantId);
  const frames = fillFrames(variant.frames, variant.base);
  const input = { mass: 65, height: 1.73, load: motion.load?.value, ...variant.input, ...extra };
  return Math.max(...Array.from({ length: 101 }, (_, i) => forcesOf(motion.model, poseAt(frames, i / 100).pose, input)[key]));
}

test('gập khuỷu khớp bài mẫu của OpenStax (470 N và 407 N)', () => {
  const { flexors, elbow } = forcesOf('curl', { forearm: [90, 0] }, { mass: 0, armMass: 2.5, load: 4 });
  assert.ok(Math.abs(flexors - 470) < 2, `${flexors}`);
  assert.ok(Math.abs(elbow - 407) < 2, `${elbow}`);
});

test('nhấc 20 kg cúi lưng nén đĩa đệm nhiều hơn gập gối và vượt ngưỡng NIOSH', () => {
  const stoop = peak('lift', 'stoop', 'disc');
  const squat = peak('lift', 'squat', 'disc');
  assert.ok(stoop > squat * 1.2, `${stoop} so với ${squat}`);
  assert.ok(stoop > DISC_LIMIT_N && squat < DISC_LIMIT_N);
});

test('lực khớp háng và gân gót nằm trong khoảng tài liệu', () => {
  const weight = 65 * 9.81;
  const free = peak('stance', 'free', 'hip') / weight;
  assert.ok(free > 2.3 && free < 2.9, `${free}`);
  assert.ok(peak('stance', 'near', 'hip') < peak('stance', 'free', 'hip'));
  assert.ok(peak('stance', 'far', 'hip') > peak('stance', 'free', 'hip'));
  assert.ok(Math.abs(peak('heel', 'one', 'achilles') / peak('heel', 'two', 'achilles') - 2) < 0.01);
});

test('squat đưa gối ra trước dồn tải vào gối, đẩy hông dồn tải vào lưng', () => {
  assert.ok(peak('squat', 'knee', 'patella') > peak('squat', 'hip', 'patella'));
  assert.ok(peak('squat', 'knee', 'disc') < peak('squat', 'hip', 'disc'));
});

test('không lực nào âm hoặc vô nghĩa ở mọi mức tải', () => {
  for (const motion of motions.filter((m) => m.model !== 'none')) {
    for (const variant of motion.variants) {
      for (const load of motion.load ? [motion.load.min, motion.load.max] : [undefined]) {
        for (const force of motion.forces) {
          const value = peak(motion.id, variant.id, force.key, { load, mass: 110 });
          assert.ok(Number.isFinite(value) && value >= 0, `${motion.id} ${variant.id} ${force.key}: ${value}`);
        }
      }
    }
  }
});

test('mỗi động tác đủ cơ, vùng dễ đau, nguồn và đúng khóa trên cả bốn mô hình', () => {
  for (const motion of motions) {
    assert.ok(motion.muscles.length >= 3 && motion.risks.length >= 2 && motion.sources.length, motion.id);
    for (const id of motion.sources) assert.ok(sources[id]?.url.startsWith('https://'), `${motion.id}: nguồn ${id}`);
    for (const key of motion.muscles.flatMap((muscle) => muscle.keys)) {
      for (const [name, keys] of MODELS) assert.ok(keys.has(key), `${name} thiếu ${key}`);
    }
    for (const { name, level, role, steady, track = [] } of motion.muscles) {
      assert.equal(level === 0, role === 'Đối kháng', `${motion.id} ${name}`);
      for (const id of Array.isArray(steady) ? steady : []) assert.ok(motion.variants.some((v) => v.id === id), `${motion.id} ${name}: ${id}`);
      for (const key of track) assert.ok(motions.some((m) => m.muscles.some((muscle) => muscle.keys.includes(key))), `${motion.id} ${name}: ${key}`);
    }
    for (const arrow of motion.arrows.filter((a) => a.force)) assert.ok(motion.forces.some((f) => f.key === arrow.force), `${motion.id} ${arrow.force}`);
    for (const variant of motion.variants) {
      const times = variant.frames.map((frame) => frame.t);
      assert.deepEqual(times, [...times].sort((a, b) => a - b));
      assert.ok(times[0] === 0 && times.at(-1) === 1, `${motion.id} ${variant.id}`);
    }
  }
});

test('đường mạch máu đủ cho cả nam và nữ, tên đoạn có trên mô hình', () => {
  const wanted = new Set([...blood.organs.flatMap((o) => Object.keys(o.loops)), ...blood.routes.flatMap((r) => [r.loop, r.lung]).filter(Boolean)]);
  for (const sex of ['male', 'female']) {
    for (const id of wanted) assert.ok(paths[sex].loops[id], `${sex} thiếu ${id}`);
    const keys = MODELS.filter(([name]) => name.startsWith(`body-${sex}`));
    for (const [id, loop] of Object.entries(paths[sex].loops)) {
      assert.ok(blood.beds[loop.bed], `${id}: lưới mao mạch ${loop.bed}`);
      for (const seg of loop.segs) {
        assert.equal(seg.parts[0][0], 0, id);
        assert.ok(seg.pts.every((p) => p.length === 4 && p.every(Number.isFinite)), id);
        for (const [, key] of seg.parts) {
          for (const [name, set] of keys) assert.ok(set.has(key), `${name} thiếu ${key}`);
        }
      }
    }
  }
});

test('phân bố cung lượng tim cộng đủ 100% và các kịch bản cục máu đông đi tới được chỗ kẹt', () => {
  for (const state of blood.states) assert.equal(blood.organs.reduce((sum, organ) => sum + organ[state.id], 0), 100, state.name);
  for (const organ of blood.organs) assert.ok(Math.abs(Object.values(organ.loops).reduce((a, b) => a + b, 0) - 1) < 1e-9, organ.name);
  for (const route of blood.routes.filter((r) => r.clot)) {
    const order = [route.loop, route.lung].flatMap((id) => paths.male.loops[id].segs.flatMap((seg) => seg.parts.map(([, key]) => baseOf(key))));
    assert.ok(order.includes(route.stop), route.name);
    assert.ok(order.includes(route.start) || ['left_atrium'].includes(route.start), route.name);
    for (const key of route.hurt) for (const [name, keys] of MODELS) assert.ok(keys.has(key), `${name} thiếu ${key}`);
  }
});

const cycle = await import(`data:text/javascript,${encodeURIComponent(read('js/simHeartCycle.js'))}`);
const beat = json('sim-heart');

test('nhịp tim: van chỉ mở khi áp lực đẩy máu đi đúng chiều, thể tích và áp lực nằm trong mức bình thường', () => {
  const { CYCLE_SECONDS, EDV, ESV, PHASES, heartAt, phaseStart } = cycle;
  assert.deepEqual(beat.phases.map((p) => p.id), PHASES.map((p) => p.id));
  assert.ok(Math.abs(60 / CYCLE_SECONDS - 70) < 0.5);
  assert.ok((EDV - ESV) / EDV > 0.52, 'phân suất tống máu');
  const at = (id, part) => {
    const i = PHASES.findIndex((p) => p.id === id);
    return heartAt(phaseStart(i) + (PHASES[i].to - phaseStart(i)) * part);
  };
  for (const id of ['squeeze', 'relax']) {
    for (const part of [0.15, 0.5, 0.9]) {
      const s = at(id, part);
      assert.ok(s.inlet < 0.02 && s.outlet < 0.02, `${id}: cả bốn van đóng`);
      assert.ok(Math.abs(s.volume - at(id, 0.5).volume) < 0.5, `${id}: thể tích không đổi`);
    }
  }
  assert.ok(at('eject', 0.5).outlet > 0.5 && at('eject', 0.5).inlet < 0.02);
  assert.ok(at('fill', 0.5).inlet > 0.5 && at('fill', 0.5).outlet < 0.02);
  assert.ok(at('fill', 0.5).lv < at('fill', 0.5).la, 'nhĩ đẩy máu xuống thất');
  assert.ok(at('eject', 0.3).lv > at('eject', 0.3).aorta, 'thất đẩy máu ra động mạch');
  const all = Array.from({ length: 400 }, (_, i) => heartAt((i / 400) * CYCLE_SECONDS));
  assert.ok(all.every((s) => !(s.inlet > 0.02 && s.outlet > 0.02)), 'hai loại van không mở cùng lúc');
  const top = (key) => Math.round(Math.max(...all.map((s) => s[key])));
  const low = (key) => Math.round(Math.min(...all.map((s) => s[key])));
  assert.deepEqual([top('volume'), low('volume'), top('lv'), low('aorta')], [EDV, ESV, 120, 80]);
  for (const key of ['volume', 'lv', 'aorta', 'la', 'inlet', 'atria']) {
    assert.ok(Math.abs(heartAt(0)[key] - heartAt(CYCLE_SECONDS - 1e-6)[key]) < 0.05, `${key} nối liền hai nhịp`);
  }
});

test('nhịp tim: mô hình nam và nữ đều có đủ buồng tim và bốn van', () => {
  const need = ['ventricle_wall', 'left_atrium', 'right_atrium', 'ascending_aorta', 'pulmonary_trunk', ...beat.valves.map((v) => v.key)];
  for (const key of need) for (const [name, keys] of MODELS) assert.ok(keys.has(key), `${name} thiếu ${key}`);
  for (const sex of ['male', 'female']) for (const { at } of beat.chambers) assert.equal(paths[sex].heart[at].length, 3);
});

test('nội dung chữ không để sót gạch ngang dài hay ký tự lạ', () => {
  for (const text of [JSON.stringify(motions), JSON.stringify(blood), JSON.stringify(beat)]) assert.ok(!/[—→]/.test(text));
});
