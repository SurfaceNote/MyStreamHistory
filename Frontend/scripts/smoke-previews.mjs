import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { languages, prefix, streamId } from './localization-fixture.mjs';
import { startSsr } from './smoke-localization.mjs';

// Run after `npm run build`. PREVIEW_OUTPUT=<folder> also saves the images to look at them.
const runtime = await startSsr();
try {
  const get = path => fetch(runtime.origin + path, { headers: { Cookie: 'private-test-cookie=secret', Authorization: 'Bearer test-private' } });
  const png = async path => {
    const response = await get(path);
    assert.equal(response.status, 200, path + '\n' + runtime.log());
    assert.equal(response.headers.get('content-type'), 'image/png', path);
    assert.match(response.headers.get('cache-control'), /public/, path);
    const data = Buffer.from(await response.arrayBuffer());
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [1200, 630], path + ': size');
    if (process.env.PREVIEW_OUTPUT) await writeFile(process.env.PREVIEW_OUTPUT + '/' + path.replace(/\W+/g, '_') + '.png', data);
    return data;
  };
  await Promise.all(languages.flatMap(language => ['', '/profile/123', '/stream/' + streamId].map(page => png('/og' + prefix(language) + page))));

  // The same address is drawn once, whatever unknown parameters are added.
  const calls = () => runtime.requests.filter(request => request.url === '/user/123').length;
  const before = calls();
  await png('/og/profile/123'); await png('/og/profile/123?utm_source=x&v=<script>');
  assert.equal(calls(), before);
  await png('/og/profile/123?v=2026-12-26');
  assert.equal(calls(), before + 1);

  for (const [path, status] of [['/og/profile/999', 404], ['/og/profile/998', 503], ['/og/news/article', 404], ['/og/profile/123/viewer/456', 404], ['/og/profile/..%2f..%2fadmin', 404]]) {
    const response = await get(path);
    assert.equal(response.status, status, path);
  }
  assert.ok(runtime.requests.every(request => !request.authorization && !request.cookie), 'Previews forwarded private credentials');

  // Every page points to an image that exists.
  for (const path of ['/ru/', '/ru/profile/123', '/de/stream/' + streamId, '/news']) {
    const html = await (await get(path)).text();
    const image = /property="og:image" content="https:\/\/mystreamhistory\.com([^"]+)"/.exec(html)?.[1];
    assert.ok(image?.startsWith('/og'), path + ': no preview image');
    await png(image.replaceAll('&amp;', '&'));
  }
  console.log('Preview images smoke passed: five languages, size, cache, errors, page tags and anonymous requests.');
} finally { runtime.child.kill(); runtime.server.close(); }
