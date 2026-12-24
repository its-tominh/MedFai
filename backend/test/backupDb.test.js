import test from 'node:test';
import assert from 'node:assert/strict';
import { backupsToPrune, sortByDependency, sourceName } from '../scripts/backupDb.js';

test('sourceName lấy mã máy chủ Neon, bỏ đuôi -pooler', () => {
  assert.equal(sourceName('postgresql://u:p@ep-a-b-123-pooler.c-2.ap-southeast-1.aws.neon.tech/neondb'), 'ep-a-b-123');
  assert.equal(sourceName('postgresql://u:p@ep-a-b-123.c-2.ap-southeast-1.aws.neon.tech/neondb'), 'ep-a-b-123');
});

test('backupsToPrune chỉ xoá bản cũ nhất của đúng CSDL', () => {
  const day = (d, source = 'ep-a') => `medfai_${source}_2026-12-${d}T140000Z.json.gz`;
  const files = [day('02'), day('01'), day('03'), day('01', 'ep-b'), 'backup.log', `${day('00')}.tmp`, 'ghi-chu.txt'];
  assert.deepEqual(backupsToPrune(files, 'ep-a', 2), [day('01')]);
  assert.deepEqual(backupsToPrune(files, 'ep-a', 3), []);
});

test('sortByDependency xếp bảng được tham chiếu trước', () => {
  const links = [{ child: 'a', parent: 'c' }, { child: 'c', parent: 'b' }, { child: 'b', parent: 'b' }];
  assert.deepEqual(sortByDependency(['a', 'b', 'c'], links), ['b', 'c', 'a']);
  assert.throws(() => sortByDependency(['a', 'b'], [{ child: 'a', parent: 'b' }, { child: 'b', parent: 'a' }]), /vòng/);
});
