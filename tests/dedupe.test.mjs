import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Dedupe = require('../src/lib/dedupe.js');

test('parseSubredditInput accepts Reddit URLs, r/ paths, and plain names while rejecting unsafe inputs', () => {
  assert.deepEqual(Dedupe.parseSubredditInput('https://www.reddit.com/r/photography/'), {
    subreddit: 'photography',
    sortFromUrl: '',
    timeFromUrl: ''
  });
  assert.deepEqual(Dedupe.parseSubredditInput('https://old.reddit.com/r/earthporn/top/?t=year'), {
    subreddit: 'earthporn',
    sortFromUrl: 'top',
    timeFromUrl: 'year'
  });
  assert.deepEqual(Dedupe.parseSubredditInput('r/photography/new'), {
    subreddit: 'photography',
    sortFromUrl: 'new',
    timeFromUrl: ''
  });
  assert.deepEqual(Dedupe.parseSubredditInput('photography'), {
    subreddit: 'photography',
    sortFromUrl: '',
    timeFromUrl: ''
  });

  assert.equal(Dedupe.parseSubredditInput('https://evil.example.com/r/photography/'), null);
  assert.equal(Dedupe.parseSubredditInput('https://www.reddit.com/user/someone/'), null);
  assert.equal(Dedupe.parseSubredditInput('a'), null);
  assert.equal(Dedupe.parseSubredditInput('bad/name/extra'), null);
});

test('buildSubredditJsonUrl constructs paginated raw_json=1 URLs', () => {
  assert.equal(
    Dedupe.buildSubredditJsonUrl({ subreddit: 'photography', sort: 'top', time: 'week', after: 't3_abc', limit: 100 }),
    'https://www.reddit.com/r/photography/top.json?raw_json=1&limit=100&t=week&after=t3_abc'
  );
  assert.equal(
    Dedupe.buildSubredditJsonUrl({ subreddit: 'photography', sort: 'new', limit: 50 }),
    'https://www.reddit.com/r/photography/new.json?raw_json=1&limit=50'
  );
});

test('extractPostIdAndIndexFromFilename parses single, gallery, and Chrome-uniquified filenames', () => {
  assert.deepEqual(
    Dedupe.extractPostIdAndIndexFromFilename('/Users/me/Downloads/Reddrop/photography - Hello (1abc23).jpg'),
    { postId: '1abc23', index: null }
  );
  assert.deepEqual(
    Dedupe.extractPostIdAndIndexFromFilename('C:\\Users\\me\\Downloads\\Reddrop\\art - Sunset (z9y8x7)_04.png'),
    { postId: 'z9y8x7', index: 3 }
  );
  assert.deepEqual(
    Dedupe.extractPostIdAndIndexFromFilename('photography - Photo (abc123) (1).jpg'),
    { postId: 'abc123', index: null }
  );
  assert.equal(Dedupe.extractPostIdAndIndexFromFilename('random_photo.jpg'), null);
});

test('buildDedupeIndex and filterDuplicateItems skip existing folder/download files and ignore deleted Chrome downloads', () => {
  const index = Dedupe.buildDedupeIndex({
    folderEntries: [
      { path: 'photography/photography - Old photo (postA).jpg' },
      { path: 'photography/photography - Gallery (galB)_01.png' },
      { path: 'photography/photography - Gallery (galB)_02.png' }
    ],
    downloadItems: [
      {
        filename: '/Users/me/Downloads/Reddrop/renamed-by-user.jpg',
        url: 'https://i.redd.it/renamedUrl.jpg',
        state: 'complete',
        exists: true
      },
      {
        // Deleted from disk -> MUST NOT block re-download when includeLedger is false
        filename: '/Users/me/Downloads/Reddrop/deleted (del123).jpg',
        url: 'https://i.redd.it/deleted.jpg',
        state: 'complete',
        exists: false
      }
    ],
    ledgerIds: ['ledgerOnly1'],
    includeLedger: false
  });

  // Single post already in folder
  assert.equal(
    Dedupe.filterDuplicateItems({
      postId: 'postA',
      items: [{ kind: 'image', candidates: ['https://i.redd.it/new.jpg'] }],
      index
    }).action,
    'skip-all'
  );

  // Deleted post allowed again when includeLedger is false
  assert.equal(
    Dedupe.filterDuplicateItems({
      postId: 'del123',
      items: [{ kind: 'image', candidates: ['https://i.redd.it/deleted.jpg'] }],
      index
    }).action,
    'download'
  );

  // Renamed existing file caught via URL key
  assert.equal(
    Dedupe.filterDuplicateItems({
      postId: 'differentId',
      items: [{ kind: 'image', candidates: ['https://i.redd.it/renamedUrl.jpg'] }],
      index
    }).action,
    'skip-all'
  );

  // Partial gallery skips _01 and _02, keeps _03 and _04 with exact originalIndex / originalTotal!
  const galRes = Dedupe.filterDuplicateItems({
    postId: 'galB',
    items: [
      { kind: 'image', candidates: ['https://i.redd.it/g1.png'] },
      { kind: 'image', candidates: ['https://i.redd.it/g2.png'] },
      { kind: 'image', candidates: ['https://i.redd.it/g3.png'] },
      { kind: 'image', candidates: ['https://i.redd.it/g4.png'] }
    ],
    index
  });
  assert.equal(galRes.action, 'skip-partial');
  assert.equal(galRes.skippedCount, 2);
  assert.equal(galRes.itemsToDownload.length, 2);
  assert.equal(galRes.itemsToDownload[0].originalIndex, 2);
  assert.equal(galRes.itemsToDownload[0].originalTotal, 4);
  assert.equal(galRes.itemsToDownload[1].originalIndex, 3);
  assert.equal(galRes.itemsToDownload[1].originalTotal, 4);

  // Recording downloaded item prevents duplicate on overlapping next page
  Dedupe.recordItemInIndex(index, 'fresh9', 0, 1, '', ['https://i.redd.it/fresh9.jpg']);
  assert.equal(
    Dedupe.filterDuplicateItems({
      postId: 'fresh9',
      items: [{ kind: 'image', candidates: ['https://i.redd.it/fresh9.jpg'] }],
      index
    }).action,
    'skip-all'
  );
});

test('matchesMediaFilters classifies images, galleries, videos, and GIFs accurately', () => {
  const imgItems = [{ kind: 'image', isAnimated: false }];
  const galItems = [{ kind: 'image', isAnimated: false }, { kind: 'image', isAnimated: false }];
  const vidItems = [{ kind: 'video', isAnimated: false }];
  const gifItems = [{ kind: 'video', isAnimated: true }];

  assert.equal(Dedupe.classifyPostMedia({}, imgItems), 'image');
  assert.equal(Dedupe.classifyPostMedia({ is_gallery: true }, galItems), 'gallery');
  assert.equal(Dedupe.classifyPostMedia({}, vidItems), 'video');
  assert.equal(Dedupe.classifyPostMedia({}, gifItems), 'gif');

  const onlyVideos = { images: false, galleries: false, videos: true, gifs: false };
  assert.equal(Dedupe.matchesMediaFilters({}, imgItems, onlyVideos), false);
  assert.equal(Dedupe.matchesMediaFilters({}, galItems, onlyVideos), false);
  assert.equal(Dedupe.matchesMediaFilters({}, vidItems, onlyVideos), true);
  assert.equal(Dedupe.matchesMediaFilters({}, gifItems, onlyVideos), false);

  const onlyGifs = { images: false, galleries: false, videos: false, gifs: true };
  assert.equal(Dedupe.matchesMediaFilters({}, gifItems, onlyGifs), true);
  assert.equal(Dedupe.matchesMediaFilters({}, vidItems, onlyGifs), false);
});

test('parseShredditHtmlPosts extracts images, galleries, videos, and pagination cursors from Shreddit HTML', () => {
  const html = `
    <shreddit-post id="t3_img1" post-type="image" content-href="https://i.redd.it/photo1.jpg"
      permalink="/r/pics/comments/img1/sunset/" post-title="Golden sunset" subreddit-prefixed-name="r/pics">
      <img src="https://preview.redd.it/photo1.jpg?width=640&amp;s=1" />
    </shreddit-post>
    <shreddit-post id="t3_ad99" promoted post-type="image" content-href="https://i.redd.it/ad.jpg"></shreddit-post>
    <shreddit-post id="t3_vid2" post-type="video" content-href="https://v.redd.it/clip77"
      permalink="/r/nature/comments/vid2/waves/" post-title="Ocean clip" subreddit-prefixed-name="r/nature">
      <shreddit-player src="https://v.redd.it/clip77/HLSPlaylist.m3u8"></shreddit-player>
    </shreddit-post>
    <faceplate-partial src="/svc/shreddit/community-more-posts/hot/?after=dDNfYWJj&amp;name=pics&amp;feedLength=25"></faceplate-partial>
  `;

  const parsed = Dedupe.parseShredditHtmlPosts(html);
  assert.equal(parsed.posts.length, 2);
  assert.equal(parsed.posts[0].postId, 'img1');
  assert.equal(parsed.posts[0].postType, 'image');
  assert.equal(parsed.posts[0].contentHref, 'https://i.redd.it/photo1.jpg');
  assert.equal(parsed.posts[1].postId, 'vid2');
  assert.equal(parsed.posts[1].postType, 'video');
  assert.ok(parsed.posts[1].videoUrls.includes('https://v.redd.it/clip77'));
  assert.equal(parsed.after, 'dDNfYWJj');
  assert.equal(parsed.nextUrl, '/svc/shreddit/community-more-posts/hot/?after=dDNfYWJj&name=pics&feedLength=25');
});

test('parseShredditHtmlPosts handles single-quoted attributes and never confuses unrelated cursor attributes', () => {
  const html = `
    <shreddit-post id='t3_sq1' post-type='image' content-href='https://i.redd.it/sq.png'
      permalink='/r/photography/comments/sq1/test/' post-title='Single quotes' subreddit-prefixed-name='r/photography'
      cursor='unrelated_token'>
      <img src='https://preview.redd.it/sq.png?width=640&amp;s=abc' />
    </shreddit-post>
  `;
  const parsed = Dedupe.parseShredditHtmlPosts(html);
  assert.equal(parsed.posts.length, 1);
  assert.equal(parsed.posts[0].postId, 'sq1');
  assert.equal(parsed.after, '');
  assert.equal(parsed.nextUrl, '');
});

test('single-post filename does not falsely mark a multi-slide gallery as already saved', () => {
  const index = Dedupe.buildDedupeIndex({
    folderEntries: [{ path: 'photography/photography - Photo (abc123).jpg' }],
    includeLedger: false
  });
  const res = Dedupe.filterDuplicateItems({
    postId: 'abc123',
    items: [
      { kind: 'image', candidates: ['https://i.redd.it/new1.jpg'] },
      { kind: 'image', candidates: ['https://i.redd.it/new2.jpg'] }
    ],
    index
  });
  assert.equal(res.action, 'download');
  assert.equal(res.itemsToDownload.length, 2);
});

test('parseShredditHtmlPosts ignores author-id t2_ attributes and blurred background imgs', () => {
  const html = `
    <shreddit-post author-id="t2_example01" id="t3_real99" post-type="image"
      content-href="https://i.redd.it/realimg.jpg"
      permalink="/r/pics/comments/real99/portrait/" post-title="Portrait">
      <img role="presentation" class="blur-bg" src="https://preview.redd.it/portrait-v0-realimg.jpg?blur=40&amp;s=1" />
      <img class="media-lightbox-img" src="https://preview.redd.it/realimg.jpg?width=1080&amp;s=2" />
    </shreddit-post>
  `;
  const parsed = Dedupe.parseShredditHtmlPosts(html);
  assert.equal(parsed.posts.length, 1);
  assert.equal(parsed.posts[0].postId, 'real99');
  assert.equal(parsed.posts[0].mediaUrls.length, 1);
  assert.equal(parsed.posts[0].mediaUrls[0], 'https://preview.redd.it/realimg.jpg?width=1080&s=2');
});

test('folder-only dedupe reflects deletions immediately and ignores copy suffixes, zero-byte files, and tracks in_progress', () => {
  assert.deepEqual(
    Dedupe.extractPostIdAndIndexFromFilename('pics - Sample (demo1a2) copy 2.jpg'),
    { postId: 'demo1a2', index: null }
  );

  // When files exist in linked folder -> skipped
  const presentIndex = Dedupe.buildDedupeIndex({
    folderEntries: [{ path: 'pics/pics - Sample (demo1a2).jpg' }],
    downloadItems: [],
    includeLedger: false
  });
  assert.equal(
    Dedupe.filterDuplicateItems({
      postId: 'demo1a2',
      items: [{ kind: 'image', candidates: ['https://i.redd.it/x.jpg'] }],
      index: presentIndex
    }).action,
    'skip-all'
  );

  // Once deleted from linked folder (folderEntries empty, stale Chrome history ignored) -> re-downloaded
  const afterDeleteIndex = Dedupe.buildDedupeIndex({
    folderEntries: [],
    downloadItems: [],
    ledgerIds: ['demo1a2'],
    includeLedger: false
  });
  assert.equal(
    Dedupe.filterDuplicateItems({
      postId: 'demo1a2',
      items: [{ kind: 'image', candidates: ['https://i.redd.it/x.jpg'] }],
      index: afterDeleteIndex
    }).action,
    'download'
  );

  // Fallback Chrome history keeps in_progress and ignores 0-byte completed files
  const fallbackIndex = Dedupe.buildDedupeIndex({
    folderEntries: [],
    downloadItems: [
      { filename: '/tmp/a (prog1).jpg', url: 'https://i.redd.it/prog1.jpg', state: 'in_progress', exists: true },
      { filename: '/tmp/b (zero1).jpg', url: 'https://i.redd.it/zero1.jpg', state: 'complete', exists: true, fileSize: 0 }
    ]
  });
  assert.equal(fallbackIndex.singlePostIds.has('prog1'), true);
  assert.equal(fallbackIndex.singlePostIds.has('zero1'), false);
});

test('parseTargetInput and buildTargetJsonUrl support both subreddits and user profiles', () => {
  assert.deepEqual(Dedupe.parseTargetInput('https://www.reddit.com/user/Sample_User/'), {
    kind: 'user',
    name: 'Sample_User',
    label: 'u/Sample_User',
    subreddit: '',
    sortFromUrl: '',
    timeFromUrl: ''
  });
  assert.deepEqual(Dedupe.parseTargetInput('https://www.reddit.com/u/demo-user/submitted/?sort=top&t=year'), {
    kind: 'user',
    name: 'demo-user',
    label: 'u/demo-user',
    subreddit: '',
    sortFromUrl: 'top',
    timeFromUrl: 'year'
  });
  assert.deepEqual(Dedupe.parseTargetInput('u/sample_user'), {
    kind: 'user',
    name: 'sample_user',
    label: 'u/sample_user',
    subreddit: '',
    sortFromUrl: '',
    timeFromUrl: ''
  });
  assert.deepEqual(Dedupe.parseTargetInput('r/photography/new'), {
    kind: 'subreddit',
    name: 'photography',
    label: 'r/photography',
    subreddit: 'photography',
    sortFromUrl: 'new',
    timeFromUrl: ''
  });
  assert.equal(Dedupe.parseTargetInput('https://evil.example.com/user/Sample_User/'), null);

  assert.equal(
    Dedupe.buildTargetJsonUrl({ kind: 'user', name: 'Sample_User', sort: 'top', time: 'week', after: 't3_abc', limit: 100 }),
    'https://www.reddit.com/user/Sample_User/submitted.json?raw_json=1&limit=100&sort=top&t=week&after=t3_abc'
  );
  assert.equal(
    Dedupe.buildTargetJsonUrl({ kind: 'user', name: 'Sample_User', sort: 'rising', limit: 50 }),
    'https://www.reddit.com/user/Sample_User/submitted.json?raw_json=1&limit=50&sort=hot'
  );
  assert.equal(
    Dedupe.buildTargetJsonUrl({ kind: 'subreddit', name: 'photography', sort: 'new', limit: 25 }),
    'https://www.reddit.com/r/photography/new.json?raw_json=1&limit=25'
  );
});

test('parseShredditHtmlPosts extracts author attribute for deep author crawling', () => {
  const html = `
    <shreddit-post id="t3_a1" author="Sample_Creator" post-type="image"
      content-href="https://i.redd.it/a1.jpg"
      permalink="/r/photography/comments/a1/shot/" post-title="Shot" subreddit-prefixed-name="r/photography">
      <img src="https://i.redd.it/a1.jpg" />
    </shreddit-post>
  `;
  const parsed = Dedupe.parseShredditHtmlPosts(html);
  assert.equal(parsed.posts.length, 1);
  assert.equal(parsed.posts[0].author, 'Sample_Creator');
});
