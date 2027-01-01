import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const manifest=JSON.parse(readFileSync(new URL('./hosted-schema-manifest.json',import.meta.url)));
let previous='';
for(const {path,gitBlobSha} of manifest.migrationCandidates){
 assert.match(path,/^supabase\/migrations\/2026\d{10}_[a-z0-9_]+\.sql$/);
 assert.ok(path>previous,'Migration candidates must be unique and ordered');
 previous=path;
 const bytes=readFileSync(new URL('../../'+path,import.meta.url));
 const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(sha,gitBlobSha,'Migration changed: '+path);
}
assert.equal(manifest.migrationCandidates.length,10);
console.log('10 migration candidate blobs verified; no SQL executed');
