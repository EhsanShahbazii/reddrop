"""Generate crisp, anti-aliased RGBA PNG icons for Reddrop using Python stdlib only."""

import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "icons")


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(edge0, edge1, x):
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def blend(dst, src):
    """Alpha-composite src (r, g, b, a in 0..1) over dst."""
    sr, sg, sb, sa = src
    dr, dg, db, da = dst
    out_a = sa + da * (1.0 - sa)
    if out_a <= 1e-6:
        return (0.0, 0.0, 0.0, 0.0)
    out_r = (sr * sa + dr * da * (1.0 - sa)) / out_a
    out_g = (sg * sa + dg * da * (1.0 - sa)) / out_a
    out_b = (sb * sa + db * da * (1.0 - sa)) / out_a
    return (out_r, out_g, out_b, out_a)


def sd_rounded_box(px, py, cx, cy, hw, hh, r):
    dx = abs(px - cx) - (hw - r)
    dy = abs(py - cy) - (hh - r)
    outside = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return outside + inside - r


def sd_segment(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    denom = vx * vx + vy * vy
    t = 0.0 if denom < 1e-9 else clamp((wx * vx + wy * vy) / denom)
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def sample_icon(nx, ny, size):
    """Evaluate icon RGBA at normalized coordinates (nx, ny) in [0, 1]."""
    aa = 1.1 / size

    # Modern rounded-square squircle
    pad = 0.04
    radius = 0.24
    d_bg = sd_rounded_box(nx, ny, 0.5, 0.5, 0.5 - pad, 0.5 - pad, radius)
    bg_alpha = 1.0 - smoothstep(-aa, aa, d_bg)
    if bg_alpha <= 0.0:
        return (0.0, 0.0, 0.0, 0.0)

    # Signature vermilion-orange to deep crimson gradient
    grad_t = clamp((nx * 0.42 + ny * 0.72) - 0.06)
    r = lerp(1.00, 0.79, grad_t)
    g = lerp(0.35, 0.16, grad_t)
    b = lerp(0.11, 0.11, grad_t)

    # Subtle specular sheen top-left for depth
    sheen = math.exp(-((nx - 0.28) ** 2 + (ny - 0.20) ** 2) / 0.16)
    r = clamp(r + 0.06 * sheen)
    g = clamp(g + 0.10 * sheen)
    b = clamp(b + 0.05 * sheen)

    col = (r, g, b, bg_alpha)

    # Crisp subtle inner edge highlight on larger sizes
    if size >= 48:
        rim_d = abs(d_bg + 0.014) - 0.008
        rim_a = (1.0 - smoothstep(-aa, aa, rim_d)) * bg_alpha * 0.20
        if rim_a > 0.0:
            col = blend(col, (1.0, 1.0, 1.0, rim_a))

    # Minimalist geometric download arrow + rounded tray
    stroke = 0.048 if size >= 48 else (0.056 if size >= 32 else 0.068)
    off = 0.022

    # Soft drop shadow
    s_tray = min(
        sd_segment(nx, ny - off, 0.26, 0.70, 0.74, 0.70),
        sd_segment(nx, ny - off, 0.26, 0.59, 0.26, 0.70),
        sd_segment(nx, ny - off, 0.74, 0.59, 0.74, 0.70),
    ) - stroke
    s_arrow = min(
        sd_segment(nx, ny - off, 0.50, 0.24, 0.50, 0.555),
        sd_segment(nx, ny - off, 0.34, 0.41, 0.50, 0.565),
        sd_segment(nx, ny - off, 0.66, 0.41, 0.50, 0.565),
    ) - stroke
    sh_a = (1.0 - smoothstep(-aa, aa * 2.2, min(s_tray, s_arrow))) * bg_alpha * 0.24
    if sh_a > 0.0:
        col = blend(col, (0.28, 0.04, 0.02, sh_a))

    # Crisp pure-white foreground mark
    d_tray = min(
        sd_segment(nx, ny, 0.26, 0.70, 0.74, 0.70),
        sd_segment(nx, ny, 0.26, 0.59, 0.26, 0.70),
        sd_segment(nx, ny, 0.74, 0.59, 0.74, 0.70),
    ) - stroke
    d_arrow = min(
        sd_segment(nx, ny, 0.50, 0.24, 0.50, 0.555),
        sd_segment(nx, ny, 0.34, 0.41, 0.50, 0.565),
        sd_segment(nx, ny, 0.66, 0.41, 0.50, 0.565),
    ) - stroke
    icon_a = (1.0 - smoothstep(-aa, aa, min(d_tray, d_arrow))) * bg_alpha
    if icon_a > 0.0:
        col = blend(col, (1.0, 1.0, 1.0, icon_a))

    return col


def encode_png(width, height, rgba_bytes):
    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def render_icon(size):
    samples = 4 if size <= 48 else 2
    buf = bytearray(size * size * 4)
    inv = 1.0 / (size * samples)
    for y in range(size):
        for x in range(size):
            ar = ag = ab = aa = 0.0
            for sy in range(samples):
                ny = (y * samples + sy + 0.5) * inv
                for sx in range(samples):
                    nx = (x * samples + sx + 0.5) * inv
                    r, g, b, a = sample_icon(nx, ny, size)
                    ar += r * a
                    ag += g * a
                    ab += b * a
                    aa += a
            avg_a = aa / (samples * samples)
            if avg_a > 1e-6:
                out_r = clamp(ar / aa)
                out_g = clamp(ag / aa)
                out_b = clamp(ab / aa)
            else:
                out_r = out_g = out_b = 0.0
            idx = (y * size + x) * 4
            buf[idx] = int(round(out_r * 255))
            buf[idx + 1] = int(round(out_g * 255))
            buf[idx + 2] = int(round(out_b * 255))
            buf[idx + 3] = int(round(clamp(avg_a) * 255))
    return encode_png(size, size, buf)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in (16, 48, 128):
        path = os.path.join(OUT_DIR, f"icon-{size}.png")
        with open(path, "wb") as f:
            f.write(render_icon(size))
        print(f"Generated {path} ({size}x{size})")


if __name__ == "__main__":
    main()
