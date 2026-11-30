import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditMedia } from '../tools/media-audit.mjs';

const path = n => `websites/siteA/itemA/00000000-0000-4000-8000-00000000000${n}.png`;

test('preserves raw, encoded URL and embedded HTML references; reports only candidates', () => {
   const database = { websiteIds: {}, websites: { siteA: { raw: path(1), media: `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/${encodeURIComponent(path(2))}?alt=media`, html: `<img src="gs://demo.appspot.com/${path(3)}">` } } };
   const result = auditMedia(database, [path(4), path(3), path(1), path(2), path(4), 'legacy/logo.png']);
   assert.deepEqual(result, { referenced: [path(1), path(2), path(3)], unreferencedInSnapshot: [path(4)], ignoredNoncanonical: ['legacy/logo.png'] });
});

test('rejects missing root structures and invalid inventory', () => {
   assert.throws(() => auditMedia({ websites: {} }, []), /full RTDB export/);
   assert.throws(() => auditMedia({ websites: {}, websiteIds: {} }, [{ name: path(1) }]), /Storage object paths/);
});
