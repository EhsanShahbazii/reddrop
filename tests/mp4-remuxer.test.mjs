import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Mp4 = require('../src/lib/mp4-remuxer.js');

function hasFfmpeg() {
  try {
    execFileSync('which', ['ffmpeg'], { stdio: 'ignore' });
    execFileSync('which', ['ffprobe'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('remuxVideoAndAudio combines fragmented DASH H.264 (with B-frames) + AAC into a valid progressive MP4', { skip: !hasFfmpeg() }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reddrop-mp4-'));
  try {
    const videoIn = path.join(tmpDir, 'DASH_720.mp4');
    const audioIn = path.join(tmpDir, 'DASH_AUDIO_128.mp4');
    const muxedOut = path.join(tmpDir, 'output.mp4');

    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'testsrc=duration=2.5:size=320x240:rate=30',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-bf', '2', '-g', '30',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      videoIn
    ]);

    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.5',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '48000',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      audioIn
    ]);

    const muxedBytes = Mp4.remuxVideoAndAudio(fs.readFileSync(videoIn), fs.readFileSync(audioIn));
    assert.ok(muxedBytes instanceof Uint8Array);
    assert.ok(muxedBytes.byteLength > 1000);
    fs.writeFileSync(muxedOut, muxedBytes);

    const probeJson = execFileSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,codec_name,width,height,nb_frames,duration',
      '-show_entries', 'format=format_name,duration',
      '-of', 'json',
      muxedOut
    ], { encoding: 'utf8' });

    const info = JSON.parse(probeJson);
    const vStream = info.streams.find((s) => s.codec_type === 'video');
    const aStream = info.streams.find((s) => s.codec_type === 'audio');

    assert.ok(vStream, 'Output MP4 must contain a video stream');
    assert.ok(aStream, 'Output MP4 must contain an audio stream');
    assert.equal(vStream.codec_name, 'h264');
    assert.equal(aStream.codec_name, 'aac');
    assert.equal(vStream.width, 320);
    assert.equal(vStream.height, 240);
    assert.equal(Number(vStream.nb_frames), 75);

    const formatDur = Number(info.format.duration);
    assert.ok(formatDur >= 2.4 && formatDur <= 2.65, `Expected ~2.5s duration, got ${formatDur}`);

    execFileSync('ffmpeg', ['-v', 'error', '-i', muxedOut, '-f', 'null', '-']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('remuxVideoAndAudio also supports progressive (non-fragmented) MP4 inputs', { skip: !hasFfmpeg() }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reddrop-mp4-prog-'));
  try {
    const videoIn = path.join(tmpDir, 'video_prog.mp4');
    const audioIn = path.join(tmpDir, 'audio_prog.mp4');
    const muxedOut = path.join(tmpDir, 'output_prog.mp4');

    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'testsrc=duration=1.5:size=160x120:rate=24',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      videoIn
    ]);
    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=660:duration=1.5',
      '-c:a', 'aac', '-b:a', '96k', '-ar', '44100',
      audioIn
    ]);

    const muxedBytes = Mp4.remuxVideoAndAudio(fs.readFileSync(videoIn), fs.readFileSync(audioIn));
    fs.writeFileSync(muxedOut, muxedBytes);

    const probeJson = execFileSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,codec_name',
      '-of', 'json',
      muxedOut
    ], { encoding: 'utf8' });
    const info = JSON.parse(probeJson);
    assert.equal(info.streams.filter((s) => s.codec_type === 'video').length, 1);
    assert.equal(info.streams.filter((s) => s.codec_type === 'audio').length, 1);

    execFileSync('ffmpeg', ['-v', 'error', '-i', muxedOut, '-f', 'null', '-']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
