import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Media = require('../src/lib/media-resolver.js');

test('decodeHtmlEntities decodes standard and numeric HTML entities', () => {
  assert.equal(
    Media.decodeHtmlEntities('https://preview.redd.it/a.jpg?width=640&amp;auto=webp&amp;s=123'),
    'https://preview.redd.it/a.jpg?width=640&auto=webp&s=123'
  );
  assert.equal(Media.decodeHtmlEntities('Cat &amp; Dog &#39;cute&#39; &quot;pic&quot;'), "Cat & Dog 'cute' \"pic\"");
  assert.equal(Media.decodeHtmlEntities('a&#x2F;b'), 'a/b');
});

test('extensionFromMime and extensionFromUrl normalize formats cleanly', () => {
  assert.equal(Media.extensionFromMime('image/jpeg; charset=utf-8'), 'jpg');
  assert.equal(Media.extensionFromMime('image/png'), 'png');
  assert.equal(Media.extensionFromMime('image/webp'), 'webp');
  assert.equal(Media.extensionFromMime('image/gif'), 'gif');
  assert.equal(Media.extensionFromMime('image/avif'), 'avif');
  assert.equal(Media.extensionFromMime('video/mp4'), 'mp4');
  assert.equal(Media.extensionFromMime('text/html'), '');

  assert.equal(Media.extensionFromUrl('https://i.redd.it/abc.JPEG?foo=1'), 'jpg');
  assert.equal(Media.extensionFromUrl('https://preview.redd.it/abc?format=pjpg&width=1080&s=xyz'), 'jpg');
  assert.equal(Media.extensionFromUrl('https://i.imgur.com/xyz.gifv'), 'gif');
});

test('isDirectImageUrl accepts image files and rejects videos and web pages', () => {
  assert.equal(Media.isDirectImageUrl('https://i.redd.it/abc123.png'), true);
  assert.equal(Media.isDirectImageUrl('https://preview.redd.it/abc123.jpg?width=640&s=aaa'), true);
  assert.equal(Media.isDirectImageUrl('https://i.imgur.com/xyz.gifv'), true);
  assert.equal(Media.isDirectImageUrl('https://example.com/photo.webp?quality=90'), true);

  assert.equal(Media.isDirectImageUrl('https://v.redd.it/abc123'), false);
  assert.equal(Media.isDirectImageUrl('https://imgur.com/a/album123'), false);
  assert.equal(Media.isDirectImageUrl('https://www.reddit.com/gallery/1abc23'), false);
  assert.equal(Media.isDirectImageUrl('https://news.example.com/story/12345'), false);
});

test('buildImageCandidates upgrades preview.redd.it to i.redd.it and keeps signed fallback', () => {
  const signedPreview = 'https://preview.redd.it/abc123.png?width=1080&amp;format=png&amp;auto=webp&amp;s=tok999';
  const result = Media.buildImageCandidates(signedPreview, {
    mediaId: 'abc123',
    mime: 'image/png'
  });

  assert.equal(result.extHint, 'png');
  assert.equal(result.isAnimated, false);
  assert.deepEqual(result.candidates, [
    'https://i.redd.it/abc123.png',
    'https://preview.redd.it/abc123.png?width=1080&format=png&auto=webp&s=tok999'
  ]);
});

test('buildImageCandidates handles slug-v0-<mediaId> Reddit preview URLs', () => {
  const signedPreview = 'https://preview.redd.it/mountain-lake-v0-x9y8z7.jpg?width=640&auto=webp&s=sig1';
  const result = Media.buildImageCandidates(signedPreview);

  assert.deepEqual(result.candidates, [
    'https://i.redd.it/mountain-lake-v0-x9y8z7.jpg',
    'https://i.redd.it/x9y8z7.jpg',
    'https://preview.redd.it/mountain-lake-v0-x9y8z7.jpg?width=640&auto=webp&s=sig1'
  ]);
});

test('buildImageCandidates prefers direct external URL over external-preview proxy', () => {
  const result = Media.buildImageCandidates(
    'https://external-preview.redd.it/hash.jpg?auto=webp&s=proxy',
    { originalUrl: 'https://i.imgur.com/winterCat.gifv' }
  );

  assert.equal(result.candidates[0], 'https://i.imgur.com/winterCat.gif');
  assert.equal(result.candidates[1], 'https://external-preview.redd.it/hash.jpg?auto=webp&s=proxy');
});

test('pickBestSrcsetUrl chooses the widest descriptor without splitting query commas', () => {
  const srcset =
    'https://preview.redd.it/pic.jpg?width=320&crop=smart&s=1 320w, ' +
    'https://preview.redd.it/pic.jpg?width=1080&crop=smart&s=2 1080w, ' +
    'https://preview.redd.it/pic.jpg?width=640&crop=smart&s=3 640w';
  assert.equal(
    Media.pickBestSrcsetUrl(srcset),
    'https://preview.redd.it/pic.jpg?width=1080&crop=smart&s=2'
  );
  assert.equal(
    Media.pickBestSrcsetUrl('https://a.test/1x.jpg 1x, https://a.test/3x.jpg 3x'),
    'https://a.test/3x.jpg'
  );
});

test('resolvePostFromJson extracts ordered mixed galleries, skips invalid items, and handles GIFs', () => {
  const payload = [
    {
      data: {
        children: [
          {
            data: {
              id: 'gal123',
              title: 'Alpine trip photos',
              subreddit_name_prefixed: 'r/earthporn',
              permalink: '/r/earthporn/comments/gal123/alpine_trip/',
              is_gallery: true,
              gallery_data: {
                items: [
                  { media_id: 'imgB', caption: 'First' },
                  { media_id: 'badItem' },
                  { media_id: 'vidItem' },
                  { media_id: 'gifItem', caption: 'Animated' },
                  { media_id: 'imgA', caption: 'Last' }
                ]
              },
              media_metadata: {
                imgA: {
                  status: 'valid',
                  e: 'Image',
                  m: 'image/png',
                  s: { u: 'https://preview.redd.it/imgA.png?width=2400&s=aaa' }
                },
                imgB: {
                  status: 'valid',
                  e: 'Image',
                  m: 'image/jpeg',
                  s: { u: 'https://preview.redd.it/imgB.jpg?width=1920&s=bbb' }
                },
                badItem: { status: 'failed', e: 'Image' },
                vidItem: {
                  status: 'valid',
                  e: 'RedditVideo',
                  dashUrl: 'https://v.redd.it/galvid1/DASHPlaylist.mpd',
                  s: { mp4: 'https://v.redd.it/galvid1/DASH_720.mp4' }
                },
                gifItem: {
                  status: 'valid',
                  e: 'AnimatedImage',
                  m: 'image/gif',
                  s: {
                    gif: 'https://i.redd.it/gifItem.gif',
                    mp4: 'https://preview.redd.it/gifItem.mp4?s=ccc'
                  }
                }
              }
            }
          }
        ]
      }
    }
  ];

  const resolved = Media.resolvePostFromJson(payload);
  assert.equal(resolved.post.id, 'gal123');
  assert.equal(resolved.post.subreddit, 'earthporn');
  assert.equal(resolved.images.length, 4);
  assert.equal(resolved.images[0].candidates[0], 'https://i.redd.it/imgB.jpg');
  assert.equal(resolved.images[1].kind, 'video');
  assert.equal(resolved.images[2].candidates[0], 'https://i.redd.it/gifItem.gif');
  assert.equal(resolved.images[2].isAnimated, true);
  assert.equal(resolved.images[3].candidates[0], 'https://i.redd.it/imgA.png');
});

test('resolvePostFromJson unwraps crossposts and preserves original media', () => {
  const payload = [
    {
      data: {
        children: [
          {
            data: {
              id: 'cross9',
              title: 'Crossposted view',
              subreddit: 'cozy',
              permalink: '/r/cozy/comments/cross9/look/',
              url_overridden_by_dest: '/r/pics/comments/orig1/cabin/',
              crosspost_parent_list: [
                {
                  id: 'orig1',
                  title: 'Alpine cabin',
                  subreddit: 'pics',
                  post_hint: 'image',
                  url_overridden_by_dest: 'https://i.redd.it/cabin.png',
                  preview: {
                    images: [{ source: { url: 'https://preview.redd.it/cabin.png?width=3000&s=sig' } }]
                  }
                }
              ]
            }
          }
        ]
      }
    }
  ];

  const resolved = Media.resolvePostFromJson(payload);
  assert.equal(resolved.images.length, 1);
  assert.equal(resolved.images[0].candidates[0], 'https://i.redd.it/cabin.png');
});

test('resolvePostFromJson handles self posts with inline images ordered by selftext', () => {
  const payload = {
    id: 'self1',
    title: 'Desk setup progression',
    subreddit: 'battlestations',
    is_self: true,
    selftext: 'Before: https://preview.redd.it/secondId.jpg After: https://preview.redd.it/firstId.png',
    media_metadata: {
      firstId: {
        status: 'valid',
        e: 'Image',
        m: 'image/png',
        s: { u: 'https://preview.redd.it/firstId.png?s=1' }
      },
      secondId: {
        status: 'valid',
        e: 'Image',
        m: 'image/jpeg',
        s: { u: 'https://preview.redd.it/secondId.jpg?s=2' }
      }
    }
  };

  const resolved = Media.resolvePostFromJson(payload);
  assert.equal(resolved.images.length, 2);
  assert.equal(resolved.images[0].candidates[0], 'https://i.redd.it/secondId.jpg');
  assert.equal(resolved.images[1].candidates[0], 'https://i.redd.it/firstId.png');
});

test('resolvePostFromJson extracts v.redd.it video with DASH manifest and audio candidates', () => {
  const payload = {
    id: 'vid1',
    title: 'Ocean waves clip',
    subreddit: 'nature',
    is_video: true,
    post_hint: 'hosted:video',
    url: 'https://v.redd.it/waves99',
    secure_media: {
      reddit_video: {
        fallback_url: 'https://v.redd.it/waves99/DASH_1080.mp4?source=fallback',
        dash_url: 'https://v.redd.it/waves99/DASHPlaylist.mpd?a=1&amp;b=2',
        hls_url: 'https://v.redd.it/waves99/HLSPlaylist.m3u8',
        is_gif: false
      }
    }
  };

  const resolved = Media.resolvePostFromJson(payload);
  assert.equal(resolved.images.length, 1);
  const item = resolved.images[0];
  assert.equal(item.kind, 'video');
  assert.equal(item.expectAudio, true);
  assert.equal(item.extHint, 'mp4');
  assert.equal(item.dashUrl, 'https://v.redd.it/waves99/DASHPlaylist.mpd?a=1&b=2');
  assert.ok(item.candidates.includes('https://v.redd.it/waves99/DASH_1080.mp4?source=fallback'));
  assert.ok(item.audioCandidates.includes('https://v.redd.it/waves99/DASH_AUDIO_128.mp4'));
  assert.ok(item.audioCandidates.includes('https://v.redd.it/waves99/CMAF_AUDIO_128.mp4'));
});

test('resolvePostFromJson handles silent Reddit GIF videos and embedded reddit_video_preview', () => {
  const gifVideo = Media.resolvePostFromJson({
    id: 'vgif1',
    title: 'Looping waterfall',
    subreddit: 'nature',
    is_video: true,
    secure_media: {
      reddit_video: {
        fallback_url: 'https://v.redd.it/loop720/DASH_720.mp4?source=fallback',
        is_gif: true
      }
    }
  });
  assert.equal(gifVideo.images.length, 1);
  assert.equal(gifVideo.images[0].kind, 'video');
  assert.equal(gifVideo.images[0].expectAudio, false);
  assert.equal(gifVideo.images[0].audioCandidates.length, 0);

  const previewVideo = Media.resolvePostFromJson({
    id: 'pv1',
    title: 'Preview clip',
    subreddit: 'pics',
    preview: {
      reddit_video_preview: {
        fallback_url: 'https://v.redd.it/prev123/DASH_480.mp4?source=fallback',
        is_gif: true
      }
    }
  });
  assert.equal(previewVideo.images.length, 1);
  assert.equal(previewVideo.images[0].kind, 'video');
});

test('parseDashManifest prefers highest H.264 video and highest AAC audio', () => {
  const mpd = `<?xml version="1.0" encoding="UTF-8"?>
  <MPD>
    <Period>
      <AdaptationSet contentType="video" mimeType="video/mp4">
        <Representation id="1" width="640" height="360" bandwidth="500000" codecs="avc1.4d401e">
          <BaseURL>CMAF_360.mp4</BaseURL>
        </Representation>
        <Representation id="2" width="1920" height="1080" bandwidth="4200000" codecs="avc1.640028">
          <BaseURL>CMAF_1080.mp4</BaseURL>
        </Representation>
        <Representation id="3" width="1920" height="1080" bandwidth="3000000" codecs="av01.0.08M.08">
          <BaseURL>CMAF_AV1_1080.mp4</BaseURL>
        </Representation>
      </AdaptationSet>
      <AdaptationSet contentType="audio" mimeType="audio/mp4">
        <Representation id="a1" bandwidth="64000" codecs="mp4a.40.2">
          <BaseURL>CMAF_AUDIO_64.mp4</BaseURL>
        </Representation>
        <Representation id="a2" bandwidth="128000" codecs="mp4a.40.2">
          <BaseURL>CMAF_AUDIO_128.mp4</BaseURL>
        </Representation>
      </AdaptationSet>
    </Period>
  </MPD>`;

  const parsed = Media.parseDashManifest(mpd, 'https://v.redd.it/xyz/DASHPlaylist.mpd');
  assert.deepEqual(parsed.videoUrls, [
    'https://v.redd.it/xyz/CMAF_1080.mp4',
    'https://v.redd.it/xyz/CMAF_360.mp4',
    'https://v.redd.it/xyz/CMAF_AV1_1080.mp4'
  ]);
  assert.deepEqual(parsed.audioUrls, [
    'https://v.redd.it/xyz/CMAF_AUDIO_128.mp4',
    'https://v.redd.it/xyz/CMAF_AUDIO_64.mp4'
  ]);
});

test('resolvePostFromJson ignores plain external news link posts', () => {
  assert.equal(
    Media.resolvePostFromJson({
      id: 'lnk1',
      title: 'Article',
      subreddit: 'news',
      post_hint: 'link',
      url_overridden_by_dest: 'https://example.com/news-story',
      preview: { images: [{ source: { url: 'https://external-preview.redd.it/thumb.jpg?s=1' } }] }
    }).images.length,
    0
  );
});

test('resolveFromDomFallback deduplicates preview and i.redd.it URLs and strips avatars', () => {
  const resolved = Media.resolveFromDomFallback({
    postId: 't3_abc',
    title: 'Golden retriever',
    subreddit: 'r/aww',
    contentHref: 'https://i.redd.it/dog1.jpg',
    mediaUrls: [
      'https://styles.redditmedia.com/t5_2qh1o/styles/communityIcon.png',
      'https://preview.redd.it/dog1.jpg?width=640&s=111',
      'https://i.redd.it/dog1.jpg',
      'https://preview.redd.it/dog2.png?width=640&s=222'
    ]
  });

  assert.equal(resolved.post.id, 'abc');
  assert.equal(resolved.post.subreddit, 'aww');
  assert.equal(resolved.images.length, 2);
  assert.equal(resolved.images[0].candidates[0], 'https://i.redd.it/dog1.jpg');
  assert.equal(resolved.images[1].candidates[0], 'https://i.redd.it/dog2.png');
});

test('resolveFromDomFallback collapses slug-v0, raw, jpeg, and blurred duplicate copies of the same photo', () => {
  const resolved = Media.resolveFromDomFallback({
    postId: 'demo3b4',
    title: 'Sample photo',
    subreddit: 'pics',
    contentHref: 'https://i.redd.it/abc123def.jpeg',
    mediaUrls: [
      'https://preview.redd.it/sample-photo-v0-abc123def.jpeg?width=640&blur=40&auto=webp&s=blur1',
      'https://preview.redd.it/sample-photo-v0-abc123def.jpeg?width=1080&auto=webp&s=sharp1',
      'https://preview.redd.it/abc123def.jpg?width=640&auto=webp&s=raw2',
      'https://i.redd.it/abc123def.jpeg'
    ]
  });

  assert.equal(resolved.images.length, 1);
  assert.equal(resolved.images[0].candidates[0], 'https://i.redd.it/abc123def.jpeg');
});

test('resolvePostFromJson and resolveFromDomFallback extract valid authors and ignore deleted/AutoModerator', () => {
  const fromJson = Media.resolvePostFromJson({
    id: 'auth1',
    title: 'Portrait',
    subreddit: 'photography',
    author: 'Sample_Photographer',
    post_hint: 'image',
    url_overridden_by_dest: 'https://i.redd.it/auth1.jpg'
  });
  assert.equal(fromJson.post.author, 'Sample_Photographer');

  const deletedJson = Media.resolvePostFromJson({
    id: 'auth2',
    title: 'Old',
    subreddit: 'photography',
    author: '[deleted]',
    post_hint: 'image',
    url_overridden_by_dest: 'https://i.redd.it/auth2.jpg'
  });
  assert.equal(deletedJson.post.author, '');

  const botDom = Media.resolveFromDomFallback({
    postId: 'auth3',
    subreddit: 'photography',
    author: 'AutoModerator',
    mediaUrls: ['https://i.redd.it/auth3.jpg']
  });
  assert.equal(botDom.post.author, '');

  const validDom = Media.resolveFromDomFallback({
    postId: 'auth4',
    subreddit: 'photography',
    author: 'u/Lens_Artist',
    mediaUrls: ['https://i.redd.it/auth4.jpg']
  });
  assert.equal(validDom.post.author, 'Lens_Artist');
});

test('needsJsonLookup skips network lookup only for direct single-image posts', () => {
  assert.equal(
    Media.needsJsonLookup({
      postType: 'image',
      contentHref: 'https://i.redd.it/direct.jpg',
      isCrosspost: false,
      imageCount: 1
    }),
    false
  );
  assert.equal(
    Media.needsJsonLookup({
      postType: 'gallery',
      contentHref: 'https://www.reddit.com/gallery/xyz',
      isCrosspost: false,
      imageCount: 4
    }),
    true
  );
  assert.equal(
    Media.needsJsonLookup({
      postType: 'video',
      contentHref: 'https://v.redd.it/abc',
      isCrosspost: false,
      imageCount: 1
    }),
    true
  );
  assert.equal(
    Media.needsJsonLookup({
      postType: 'image',
      contentHref: 'https://preview.redd.it/abc.jpg?s=1',
      isCrosspost: false,
      imageCount: 1
    }),
    true
  );
});

test('buildDownloadPath formats tidy paths including Unicode titles and Windows reserved names', () => {
  assert.equal(
    Media.buildDownloadPath({
      subreddit: 'aww',
      title: 'Cute: Dog / Lake? *Yes*',
      postId: 't3_12ab',
      ext: 'jpeg'
    }),
    'Reddrop/aww - Cute Dog Lake Yes (12ab).jpg'
  );

  assert.equal(
    Media.buildDownloadPath({
      subreddit: 'art',
      title: 'Kyoto Sunset Illustration',
      postId: 'p9',
      index: 0,
      total: 12,
      ext: 'png',
      organizeBySubreddit: true
    }),
    'Reddrop/art/art - Kyoto Sunset Illustration (p9)_01.png'
  );

  assert.equal(Media.sanitizeFilenamePart('CON'), '_CON');
});

test('buildJsonUrl always appends /.json?raw_json=1 safely', () => {
  assert.equal(
    Media.buildJsonUrl('/r/pics/comments/1abc23/mountain_view/'),
    'https://www.reddit.com/r/pics/comments/1abc23/mountain_view/.json?raw_json=1'
  );
});
