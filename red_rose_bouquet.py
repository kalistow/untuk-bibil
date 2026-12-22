"""
Digital Red Rose Bouquet — Built Purely Out of Code

Re-creates the 3D code-token mosaic flower bouquet animation with lush
crimson/scarlet 3D red roses, rose leaves, pleated wrapping paper, silk
ribbon bow, fluttering blue morpho butterfly with sparkling dust trail,
smooth zoom-in/zoom-out camera motion, and a live-scrolling syntax-highlighted
source-code panel at the bottom.

Modes:
  - Interactive window (default):
      python d:\\Trend\\red_rose_bouquet.py
      Controls: [Space] Pause/Play | [R] Replay | [S] Export MP4 | [Q]/[ESC] Quit
  - Direct MP4 export (720x1280 @ 30 FPS, 15s):
      python d:\\Trend\\red_rose_bouquet.py --export d:\\Trend\\red_rose_bouquet.mp4
"""

import argparse
import math
import os
import re
import time

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont


# ---------------------------------------------------------------------------
# Display & Grid Constants (720x1280 Portrait 9:16)
# ---------------------------------------------------------------------------

FRAME_W = 720
FRAME_H = 1280
VIEW_W = 720
VIEW_H = 792          # 99 rows * 8 px
CELL_W = 5
CELL_H = 8
GRID_COLS = VIEW_W // CELL_W   # 144
GRID_ROWS = VIEW_H // CELL_H   # 99

FPS = 30
DURATION_S = 15.0
TOTAL_FRAMES = int(FPS * DURATION_S)

TAU = math.tau
GOLDEN = math.pi * (3.0 - math.sqrt(5.0))

# Material IDs & repeating ASCII code tokens
ROSE_M = 0
LEAF_M = 1
PAPER_M = 2
RIBBON_M = 3
MORPHO_M = 4

MAT_TOKENS = {
    ROSE_M: "rose{}",
    LEAF_M: "leaf()",
    PAPER_M: "paper[]-",
    RIBBON_M: "ribbon[]",
    MORPHO_M: "morpho[]",
}

# Bouquet dimensions & color palettes (RGB)
DOME_CENTER = np.array([0.0, 0.25, 0.0], dtype=np.float32)
ROSE_SIZE = 1.04

ROSE_CORE_DARK = (38, 2, 8)
ROSE_DARK = (118, 6, 20)
ROSE_MID = (202, 16, 38)
ROSE_LIGHT = (248, 42, 66)
ROSE_RIM = (255, 142, 155)

LEAF_DARK = (12, 44, 18)
LEAF_LIGHT = (64, 142, 62)

PAPER_DARK = (96, 44, 58)
PAPER_LIGHT = (210, 138, 154)
PAPER_EDGE = (255, 226, 232)

RIBBON_DARK = (164, 132, 142)
RIBBON_LIGHT = (245, 230, 235)


# ---------------------------------------------------------------------------
# Math & Geometry Helpers
# ---------------------------------------------------------------------------

def smoothstep(edge0: float, edge1: float, x):
    """Hermite smoothstep interpolation supporting scalars and NumPy arrays."""
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rgb(c: tuple) -> np.ndarray:
    return np.array(c, dtype=np.float32) / 255.0


def mix(a, b, t):
    return a * (1.0 - t) + b * t


def normalize(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-8)


def flower_frame(axis: np.ndarray, spin: float) -> np.ndarray:
    """Build an orthonormal 3x3 basis whose local +Y points along `axis`."""
    up = np.asarray(axis, dtype=np.float32)
    up = up / max(float(np.linalg.norm(up)), 1e-8)
    ref = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    if abs(float(np.dot(up, ref))) > 0.94:
        ref = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    right = np.cross(ref, up)
    right /= max(float(np.linalg.norm(right)), 1e-8)
    fwd = np.cross(up, right)
    c, s = math.cos(spin), math.sin(spin)
    r_rot = right * c + fwd * s
    f_rot = -right * s + fwd * c
    return np.stack([r_rot, up, f_rot], axis=0)


def sheet_normals(grid: np.ndarray) -> np.ndarray:
    """Compute smooth surface normals across a 2D parametric grid (H, W, 3)."""
    du = np.gradient(grid, axis=1)
    dv = np.gradient(grid, axis=0)
    n = np.cross(du, dv)
    return normalize(n)


def spread_order(rows: int, cols: int) -> np.ndarray:
    """Deterministic pseudo-random assembly order in [0, 1] across a patch."""
    yy, xx = np.mgrid[:rows, :cols].astype(np.float32)
    val = np.sin(xx * 12.9898 + yy * 78.233) * 43758.5453
    return val - np.floor(val)


# ---------------------------------------------------------------------------
# Point Cloud Container
# ---------------------------------------------------------------------------

class Points:
    """Stores 3D mosaic particles with normals, RGB colors, material IDs, and reveal times."""

    def __init__(self):
        self._pos = []
        self._nrm = []
        self._col = []
        self._mat = []
        self._t0 = []
        self._scatter = []

    def add(
        self,
        pos: np.ndarray,
        nrm: np.ndarray,
        color: np.ndarray,
        mat: int,
        order: np.ndarray,
        t_start: float = 0.4,
        t_span: float = 2.2,
    ):
        p = np.asarray(pos, dtype=np.float32).reshape(-1, 3)
        if len(p) == 0:
            return
        n = np.asarray(nrm, dtype=np.float32).reshape(-1, 3)
        c = np.asarray(color, dtype=np.float32).reshape(-1, 3)
        o = np.asarray(order, dtype=np.float32).reshape(-1)
        m = np.full(len(p), mat, dtype=np.uint8)

        # Time when each point finishes assembling
        t0 = t_start + o * t_span

        # Swirl scatter offset from left/upper wake
        rng = np.random.default_rng(mat * 997 + len(self._pos))
        ang = rng.uniform(0.0, TAU, len(p)).astype(np.float32)
        rad = rng.uniform(1.6, 5.2, len(p)).astype(np.float32)
        sc = np.stack([
            -3.8 + np.cos(ang) * rad * 0.7,
            rng.uniform(-1.5, 2.8, len(p)).astype(np.float32),
            np.sin(ang) * rad * 0.7,
        ], axis=-1)

        self._pos.append(p)
        self._nrm.append(n)
        self._col.append(c)
        self._mat.append(m)
        self._t0.append(t0)
        self._scatter.append(sc)

    def build(self) -> dict:
        return {
            "pos": np.concatenate(self._pos, axis=0),
            "nrm": np.concatenate(self._nrm, axis=0),
            "col": np.concatenate(self._col, axis=0),
            "mat": np.concatenate(self._mat, axis=0),
            "t0": np.concatenate(self._t0, axis=0),
            "scatter": np.concatenate(self._scatter, axis=0),
        }


# ---------------------------------------------------------------------------
# Procedural 3D Red Rose Bouquet Builders
# ---------------------------------------------------------------------------

def build_paper(points: Points, spacing: float = 0.032) -> None:
    """Build two-layer pleated wrapping paper cone dipping lower in front."""
    stops = (0.0, 0.16, 0.27, 0.42, 0.72, 0.88, 1.0)
    radii = (1.10, 0.68, 0.42, 0.62, 2.05, 2.60, 2.82)
    heights = (-4.85, -4.12, -3.65, -2.15, -0.78, -0.05, 0.42)

    for layer, (corners, turn, gap) in enumerate(((5, 0.2, 0.0), (6, 0.75, 0.08))):
        a = np.linspace(0.0, TAU, int(TAU * 2.5 / spacing), endpoint=False)[None, :]
        s = np.linspace(0.0, 1.0, int(6.4 / spacing))[:, None]
        wedge = np.abs(((a / TAU * corners + turn) % 1.0) * 2.0 - 1.0)
        q = s * (0.84 + (0.25 - 0.05 * layer) * wedge ** 1.2)
        fold = np.sin(a * corners * 3.0 + 1.4 * layer) + 0.5 * np.sin(a * corners * 5.0 + 2.0)

        r = np.interp(q, stops, radii) + gap * smoothstep(0.2, 0.8, q)
        r = r * (
            1.0
            + 0.045 * fold * smoothstep(0.02, 0.35, q) * (1.0 - 0.45 * q)
            + 0.05 * fold * smoothstep(0.12, 0.0, q)
        )
        # Dip front edge (+Z, cos(a)>0) lower & raise back collar slightly so roses pop
        front_dip = (0.55 * np.cos(a) - 0.25) * smoothstep(0.45, 1.0, q)
        y = np.interp(q, stops, heights) - 0.10 * layer * smoothstep(0.3, 0.9, q) - front_dip
        grid = np.stack([r * np.sin(a), y, r * np.cos(a)], axis=-1)

        tone = (
            0.58
            + 0.12 * fold
            + 0.24 * smoothstep(0.35, 1.0, s)
            - 0.42 * np.exp(-((q - 0.26) / 0.06) ** 2)
        )
        color = mix(rgb(PAPER_DARK), rgb(PAPER_LIGHT), np.clip(tone, 0.0, 1.0)[..., None])
        color = mix(color, rgb(PAPER_EDGE), (0.72 * smoothstep(0.97, 0.995, s))[..., None])
        nrm = sheet_normals(grid)
        order = spread_order(*grid.shape[:2])
        keep = (order * 7.0) % 1.0 < np.maximum(0.42, 2.2 * r / 2.82)

        reveal_order = np.clip(0.15 + 0.55 * s + 0.30 * order, 0.0, 1.0)
        points.add(grid[keep], nrm[keep], color[keep], PAPER_M, reveal_order[keep], t_start=0.35, t_span=1.45)


def build_ribbon(points: Points, spacing: float = 0.045) -> None:
    """Build silk wrap band, twin bow loops, and ribbon tails at the waist."""
    y_waist = -3.72
    r_waist = 0.47

    # 1. Cinched waist band
    a = np.linspace(0.0, TAU, int(TAU * 0.55 / spacing), endpoint=False)[None, :]
    v = np.linspace(-0.14, 0.14, 6)[:, None]
    r = r_waist + 0.03 * np.cos(v * 10.0)
    band = np.stack(np.broadcast_arrays(r * np.sin(a), y_waist + v, r * np.cos(a)), axis=-1)
    tone = 0.5 + 0.35 * np.cos(v * 12.0) + 0.12 * np.sin(a * 2.0)
    col = mix(rgb(RIBBON_DARK), rgb(RIBBON_LIGHT), np.clip(tone, 0.0, 1.0)[..., None])
    nrm = sheet_normals(band)
    order = spread_order(*band.shape[:2])
    points.add(band, nrm, col, RIBBON_M, order, t_start=0.85, t_span=1.05)

    # 2. Left & right bow loops on the front face (+Z)
    for side in (-1.0, 1.0):
        t = np.linspace(0.0, TAU, 36)[None, :]
        w_rib = np.linspace(-1.0, 1.0, 7)[:, None]
        lx = side * (0.28 + 0.42 * (0.5 - 0.5 * np.cos(t)))
        ly = y_waist + 0.06 + 0.24 * np.sin(t) + 0.11 * w_rib
        lz = r_waist + 0.08 + 0.14 * np.sin(t * 0.5)
        loop = np.stack(np.broadcast_arrays(lx, ly, lz), axis=-1)
        ltone = 0.48 + 0.38 * (1.0 - np.abs(w_rib)) + 0.12 * np.sin(t)
        lcol = mix(rgb(RIBBON_DARK), rgb(RIBBON_LIGHT), np.clip(ltone, 0.0, 1.0)[..., None])
        lnrm = np.broadcast_to(np.array([0.0, 0.2, 0.98], dtype=np.float32), loop.shape)
        lorder = spread_order(*loop.shape[:2])
        points.add(loop, lnrm, lcol, RIBBON_M, lorder, t_start=0.95, t_span=1.10)

    # 3. Two flowing ribbon tails
    for side, angle_out in ((-1.0, 0.32), (1.0, 0.24)):
        s = np.linspace(0.0, 1.0, 22)[:, None]
        u = np.linspace(-1.0, 1.0, 6)[None, :]
        tx = side * (0.10 + angle_out * s + 0.08 * np.sin(s * 3.5)) + 0.09 * u
        ty = y_waist - 0.08 - 0.95 * s
        tz = r_waist + 0.07 + 0.06 * np.sin(s * 4.0) + 0.02 * u
        tail = np.stack(np.broadcast_arrays(tx, ty, tz), axis=-1)
        ttone = 0.45 + 0.35 * (1.0 - np.abs(u)) + 0.15 * (1.0 - s)
        tcol = mix(rgb(RIBBON_DARK), rgb(RIBBON_LIGHT), np.clip(ttone, 0.0, 1.0)[..., None])
        tnrm = np.broadcast_to(np.array([0.0, 0.15, 0.98], dtype=np.float32), tail.shape)
        torder = spread_order(*tail.shape[:2])
        points.add(tail, tnrm, tcol, RIBBON_M, torder, t_start=1.05, t_span=1.10)


def build_rose(
    points: Points,
    axis: np.ndarray,
    size_scale: float,
    spin: float,
    spacing: float,
    t_start: float,
) -> None:
    """Build a lush 3D crimson/scarlet red rose with 22 spiral phyllotaxis petals."""
    frame = flower_frame(axis, spin)
    rose_r = ROSE_SIZE * size_scale
    origin = DOME_CENTER + axis * (1.62 + 0.14 * size_scale)
    petals = 22

    for k in range(petals):
        q = k / (petals - 1)
        reach = rose_r * (0.72 + 0.46 * q)
        span = 1.45 - 0.55 * q
        ns = max(7, int(0.95 * reach / spacing))
        nu = max(7, int(2.2 * span * rose_r * (0.28 + 0.72 * q) / spacing))

        s = np.linspace(0.18, 1.0, ns)[:, None]
        u = np.linspace(-1.0, 1.0, nu)[None, :]

        # Inner petals stand tightly vertical; outer petals unfurl & curl outward
        lean = math.radians(6.0 + 64.0 * (q ** 1.15))
        curl = 0.60 * q * smoothstep(0.55, 1.0, s)
        edge = 1.0 - 0.22 * (np.abs(u) ** 2.4)

        radius = 0.03 + 0.11 * q + reach * s * edge * math.sin(lean) * (0.78 + 0.14 * curl)
        radius = radius + 0.03 * u * (1.0 - 0.4 * q)
        height = reach * s * edge * math.cos(lean) * (1.0 - 0.10 * q) - 0.10 * curl + 0.06 * (1.0 - q)

        angle = GOLDEN * k + u * span
        local = np.stack([radius * np.cos(angle), height, radius * np.sin(angle)], axis=-1)
        pos = origin + local @ frame

        # Multi-stop velvet crimson-to-scarlet shading + delicate rim highlight
        depth_shade = smoothstep(0.18, 0.88, s) * (0.35 + 0.65 * q) + 0.07 * math.sin(k * 2.1)
        velvet = np.clip(depth_shade, 0.0, 1.0)
        col = mix(rgb(ROSE_CORE_DARK), rgb(ROSE_DARK), smoothstep(0.0, 0.35, velvet)[..., None])
        col = mix(col, rgb(ROSE_MID), smoothstep(0.28, 0.72, velvet)[..., None])
        col = mix(col, rgb(ROSE_LIGHT), smoothstep(0.65, 1.0, velvet)[..., None])

        # Bright scarlet-rose edge highlight along curled upper petal tips
        rim = smoothstep(0.86, 1.0, s) * (0.45 + 0.55 * q) * (1.0 - 0.45 * np.abs(u))
        col = mix(col, rgb(ROSE_RIM), np.clip(rim * 0.72, 0.0, 1.0)[..., None])

        # Subtle radial AO near flower base
        ao = 1.0 - 0.38 * smoothstep(0.45, 0.05, s) * (1.0 - 0.4 * q)
        col = col * ao[..., None]

        nrm = sheet_normals(pos)
        order = np.clip(0.35 * q + 0.65 * spread_order(*pos.shape[:2]), 0.0, 1.0)
        points.add(pos, nrm, col, ROSE_M, order, t_start=t_start, t_span=1.65)


def build_leaf(
    points: Points,
    origin: np.ndarray,
    axis: np.ndarray,
    spin: float,
    length: float = 1.15,
    width: float = 0.52,
    spacing: float = 0.048,
    t_start: float = 1.25,
) -> None:
    """Build a curved 3D serrated-look rose leaf with central vein highlight."""
    frame = flower_frame(axis, spin)
    ns = max(8, int(length / spacing))
    nu = max(7, int(width * 2.0 / spacing))
    s = np.linspace(0.0, 1.0, ns)[:, None]
    u = np.linspace(-1.0, 1.0, nu)[None, :]

    profile = np.sin(math.pi * (s ** 0.75)) * (1.0 - 0.15 * s)
    # Subtle serrated edge ripple
    serrate = 1.0 + 0.08 * np.sin(s * 24.0) * (np.abs(u) > 0.6)
    lx = u * width * profile * serrate
    lz = s * length
    ly = 0.16 * np.sin(s * math.pi) - 0.12 * (s ** 2) - 0.08 * (u ** 2) * profile

    local = np.stack(np.broadcast_arrays(lx, ly, lz), axis=-1)
    pos = origin + local @ frame

    vein = np.exp(-((u / 0.14) ** 2)) * 0.42 * (1.0 - s * 0.4)
    tone = 0.35 + 0.45 * s + vein + 0.15 * (1.0 - np.abs(u))
    col = mix(rgb(LEAF_DARK), rgb(LEAF_LIGHT), np.clip(tone, 0.0, 1.0)[..., None])
    nrm = sheet_normals(pos)
    order = spread_order(*pos.shape[:2])
    points.add(pos, nrm, col, LEAF_M, order, t_start=t_start, t_span=1.40)


def build_red_rose_bouquet() -> dict:
    """Assemble the complete 3D Red Rose Bouquet point cloud."""
    pts = Points()
    build_paper(pts, spacing=0.032)
    build_ribbon(pts, spacing=0.032)

    # 13 blooming red roses packed into a natural dome (hero center + two rings)
    rose_specs = [
        # Center hero rose (faces camera / slight up tilt)
        ((0.00, 0.88, 0.46), 1.08, 0.3, 1.45),
        # Inner ring (5 lush roses)
        ((0.46, 0.78, 0.42), 0.96, 1.1, 1.55),
        ((-0.46, 0.78, 0.42), 0.96, 2.2, 1.60),
        ((0.36, 0.52, 0.78), 0.98, 0.8, 1.50),
        ((-0.36, 0.52, 0.78), 0.98, 1.9, 1.52),
        ((0.00, 0.98, -0.18), 0.92, 2.7, 1.65),
        # Outer ring (7 medium roses framing the dome)
        ((0.78, 0.48, 0.40), 0.88, 0.4, 1.68),
        ((-0.78, 0.48, 0.40), 0.88, 1.5, 1.70),
        ((0.00, 0.30, 0.95), 0.94, 2.1, 1.58),
        ((0.64, 0.34, 0.68), 0.86, 2.9, 1.72),
        ((-0.64, 0.34, 0.68), 0.86, 0.9, 1.74),
        ((0.52, 0.76, -0.36), 0.84, 1.4, 1.78),
        ((-0.52, 0.76, -0.36), 0.84, 2.4, 1.80),
    ]
    for idx, (ax, sc, sp, ts) in enumerate(rose_specs):
        axis = np.array(ax, dtype=np.float32)
        axis /= float(np.linalg.norm(axis))
        build_rose(pts, axis=axis, size_scale=sc, spin=sp, spacing=0.032, t_start=ts)

    # Outer collar of green rose leaves framing the red roses against the paper
    num_leaves = 16
    for i in range(num_leaves):
        ang = (i / num_leaves) * TAU + 0.18
        ax = np.array([math.sin(ang) * 0.90, 0.36, math.cos(ang) * 0.90], dtype=np.float32)
        ax /= float(np.linalg.norm(ax))
        origin = DOME_CENTER + ax * 1.72
        leaf_dir = np.array([math.sin(ang) * 0.96, 0.10, math.cos(ang) * 0.96], dtype=np.float32)
        leaf_dir /= float(np.linalg.norm(leaf_dir))
        build_leaf(pts, origin=origin, axis=leaf_dir, spin=ang, length=1.18, width=0.48, spacing=0.034, t_start=1.20)

    return pts.build()


# ---------------------------------------------------------------------------
# Animated 3D Blue Morpho Butterfly + Particle Dust Trail
# ---------------------------------------------------------------------------

class MorphoButterfly:
    """3D pixelated blue morpho butterfly with flapping wings and trailing sparkles."""

    def __init__(self):
        # Prebuild wing half-grids in local XY (x >= 0)
        u = np.linspace(0.05, 1.0, 14)[None, :]
        v = np.linspace(-1.0, 1.0, 16)[:, None]
        # Forewing + hindwing silhouette
        fore = np.exp(-((v - 0.38) / 0.48) ** 2) * 1.0
        hind = np.exp(-((v + 0.48) / 0.42) ** 2) * 0.78
        span = np.maximum(fore, hind) * (0.28 + 0.72 * np.sin(u * math.pi * 0.88))

        wx = u * span * 0.72
        wy = v * 0.56 + 0.15 * u * (v > 0)
        wz = np.zeros_like(wx)
        self.wing_local = np.stack([wx, wy, wz], axis=-1).reshape(-1, 3)

        # Iridescent cobalt-cyan center + dark velvet margin
        dist_edge = np.maximum(u, np.abs(v) * 0.92)
        is_border = (dist_edge > 0.88) | (u < 0.10)
        wing_col = mix(
            rgb((110, 215, 255)),
            rgb((26, 98, 240)),
            smoothstep(0.15, 0.85, u)[..., None],
        )
        wing_col = np.where(is_border[..., None], rgb((20, 16, 22)), wing_col)
        self.wing_col = wing_col.reshape(-1, 3)

        # Body points
        by = np.linspace(-0.42, 0.42, 10)
        self.body_local = np.stack([np.zeros_like(by), by, np.zeros_like(by)], axis=-1)
        self.body_col = np.tile(rgb((26, 22, 24)), (len(by), 1))

        self.dust = []

    def flight_pose(self, t: float):
        """Return (world_pos, yaw, pitch, flap_angle) over the 15s animation."""
        if t < 3.6:
            p = smoothstep(0.0, 3.6, t)
            x = -4.2 + 5.8 * p + 0.5 * math.sin(t * 2.5)
            y = -0.3 + 2.5 * p + 0.55 * math.sin(t * 3.1)
            z = 2.6 - 0.6 * p + 0.6 * math.cos(t * 2.0)
            yaw = 0.7 - 0.4 * p
            flap = 0.85 * math.sin(t * 16.0)
        elif t < 9.5:
            p = (t - 3.6) / 5.9
            ang = p * TAU * 0.95 + 0.5
            x = 1.6 * math.cos(ang) + 0.35
            y = 2.25 + 0.45 * math.sin(ang * 2.0)
            z = 1.6 + 1.1 * math.sin(ang)
            yaw = -ang + 1.2
            flap = 0.75 * math.sin(t * 13.0)
        else:
            p = smoothstep(9.5, 13.8, t)
            x = 1.9 * (1.0 - p) + 0.15 * p + 0.08 * math.sin(t * 1.8)
            y = 2.45 * (1.0 - p) + 2.18 * p + 0.08 * math.cos(t * 2.3)
            z = 1.9 * (1.0 - p) + 1.45 * p
            yaw = 0.45 * (1.0 - p) + 0.25 * math.sin(t * 1.2)
            flap = (0.70 - 0.35 * p) * math.sin(t * (12.0 - 4.0 * p))
        pitch = 0.35
        return np.array([x, y, z], dtype=np.float32), yaw, pitch, flap

    def sample(self, t: float, dt: float = 1.0 / FPS):
        """Return (pos, nrm, col, dust_pos, dust_col) in world space."""
        center, yaw, pitch, flap = self.flight_pose(t)
        cy, sy = math.cos(yaw), math.sin(yaw)
        cp, sp = math.cos(pitch), math.sin(pitch)
        rot_y = np.array([[cy, 0.0, sy], [0.0, 1.0, 0.0], [-sy, 0.0, cy]], dtype=np.float32)
        rot_x = np.array([[1.0, 0.0, 0.0], [0.0, cp, -sp], [0.0, sp, cp]], dtype=np.float32)
        basis = rot_x @ rot_y

        cf, sf = math.cos(flap), math.sin(flap)
        # Right wing & mirrored left wing
        rw = self.wing_local.copy()
        rw_x = rw[:, 0] * cf
        rw_z = rw[:, 0] * sf
        rw[:, 0], rw[:, 2] = rw_x, rw_z

        lw = self.wing_local.copy()
        lw_x = -lw[:, 0] * cf
        lw_z = lw[:, 0] * sf
        lw[:, 0], lw[:, 2] = lw_x, lw_z

        local_pts = np.concatenate([rw, lw, self.body_local], axis=0)
        cols = np.concatenate([self.wing_col, self.wing_col, self.body_col], axis=0)
        world_pos = center + local_pts @ basis.T
        nrms = np.tile(np.array([0.0, 0.4, 0.9], dtype=np.float32), (len(world_pos), 1))

        # Spawn glittering cyan-white dust trail during flight
        if t < 12.5:
            spawn_n = 14 if t < 4.5 else 6
            rng = np.random.default_rng(int(t * 1000) + 7)
            for _ in range(spawn_n):
                off = rng.normal(0.0, 0.22, 3).astype(np.float32)
                vel = np.array([
                    rng.uniform(-0.35, 0.35),
                    rng.uniform(-0.65, -0.10),
                    rng.uniform(-0.25, 0.25),
                ], dtype=np.float32)
                dcol = mix(rgb((115, 225, 255)), rgb((255, 255, 255)), float(rng.uniform(0.0, 1.0)))
                self.dust.append([center + off, vel, dcol, 1.0])

        kept_dust = []
        d_pos, d_col = [], []
        for p, v, c, life in self.dust:
            p = p + v * dt
            life -= dt * 0.65
            if life > 0.04:
                kept_dust.append([p, v, c, life])
                d_pos.append(p)
                d_col.append(c * life)
        self.dust = kept_dust[-520:]

        if d_pos:
            return world_pos, nrms, cols, np.array(d_pos, dtype=np.float32), np.array(d_col, dtype=np.float32)
        return world_pos, nrms, cols, np.empty((0, 3), dtype=np.float32), np.empty((0, 3), dtype=np.float32)


# ---------------------------------------------------------------------------
# Fast Vectorized Code-Token Mosaic Renderer + Scrolling IDE Code Panel
# ---------------------------------------------------------------------------

class MosaicRenderer:
    """Renders 3D points onto a 144x99 (5x8 px) Consolas code-token cell grid."""

    def __init__(self):
        font_path = r"C:\Windows\Fonts\consola.ttf"
        if not os.path.exists(font_path):
            font_path = r"C:\Users\Lenovo\AppData\Roaming\Python\Python313\site-packages\matplotlib\mpl-data\fonts\ttf\DejaVuSansMono.ttf"
        font = ImageFont.truetype(font_path, 7)

        # Build unique character set from material tokens
        chars = sorted({ch for tok in MAT_TOKENS.values() for ch in tok})
        self.char_to_idx = {ch: i for i, ch in enumerate(chars)}
        self.glyphs = np.zeros((len(chars), CELL_H, CELL_W), dtype=np.float32)

        for idx, ch in enumerate(chars):
            im = Image.new("L", (CELL_W, CELL_H), 0)
            draw = ImageDraw.Draw(im)
            draw.text((0, 0), ch, fill=255, font=font)
            arr = np.asarray(im, dtype=np.float32) / 255.0
            self.glyphs[idx] = np.clip(arr * 1.15, 0.0, 1.0)

        # Precompute (5 materials, 144 columns) character lookup table
        self.mat_col_char = np.zeros((len(MAT_TOKENS), GRID_COLS), dtype=np.int32)
        for mat_id, tok in MAT_TOKENS.items():
            for col in range(GRID_COLS):
                ch = tok[col % len(tok)]
                self.mat_col_char[mat_id, col] = self.char_to_idx[ch]

        self.col_indices = np.arange(GRID_COLS)[None, :]
        self.z_buf = np.empty((GRID_ROWS, GRID_COLS), dtype=np.float32)
        self.rgb_buf = np.empty((GRID_ROWS, GRID_COLS, 3), dtype=np.float32)
        self.mat_buf = np.empty((GRID_ROWS, GRID_COLS), dtype=np.uint8)
        self.hit_buf = np.empty((GRID_ROWS, GRID_COLS), dtype=bool)

    def render_view(self, cloud: dict, butterfly: MorphoButterfly, t: float) -> np.ndarray:
        """Project 3D scene and rasterize into (VIEW_H, VIEW_W, 3) uint8 BGR image."""
        pos = cloud["pos"]
        nrm = cloud["nrm"]
        col = cloud["col"]
        mat = cloud["mat"]
        t0 = cloud["t0"]
        scatter = cloud["scatter"]

        # Butterfly sample
        b_pos, b_nrm, b_col, d_pos, d_col = butterfly.sample(t)

        # Assembly progress per point: p=0 scattered dust, p=1 snapped mosaic cell
        prog = smoothstep(0.0, 1.0, (t - (t0 - 0.85)) / 0.85)
        settled = prog >= 0.999
        active = prog > 0.01

        flying = active & (~settled)
        cur_pos = pos.copy()
        if np.any(flying):
            rem = (1.0 - prog[flying]) ** 2
            cur_pos[flying] = pos[flying] + scatter[flying] * rem[:, None]

        # Camera orbit, sway, and 5.8s->14.2s zoom-in / zoom-out timeline
        yaw = 0.14 * math.sin(t * 0.72)
        pitch = 0.14 + 0.04 * math.cos(t * 0.52)

        zoom_in = float(smoothstep(5.8, 9.2, t))
        zoom_out = float(smoothstep(11.4, 14.3, t))
        zoom = 1.0 + 1.55 * zoom_in * (1.0 - zoom_out)
        # Center full bouquet nicely in y=40..760; zoom smoothly into hero red roses (y~1.35)
        target_y = -0.82 + 2.15 * zoom_in * (1.0 - zoom_out)
        target_x = 0.12 * zoom_in * (1.0 - zoom_out)

        cy, sy = math.cos(yaw), math.sin(yaw)
        cp, sp = math.cos(pitch), math.sin(pitch)
        rot_y = np.array([[cy, 0.0, sy], [0.0, 1.0, 0.0], [-sy, 0.0, cy]], dtype=np.float32)
        rot_x = np.array([[1.0, 0.0, 0.0], [0.0, cp, -sp], [0.0, sp, cp]], dtype=np.float32)
        cam_rot = (rot_x @ rot_y).T

        # Combine settled mosaic points + butterfly points
        m_pos = np.concatenate([cur_pos[settled], b_pos], axis=0)
        m_nrm = np.concatenate([nrm[settled], b_nrm], axis=0)
        m_col = np.concatenate([col[settled], b_col], axis=0)
        m_mat = np.concatenate([mat[settled], np.full(len(b_pos), MORPHO_M, dtype=np.uint8)], axis=0)

        # Rotate & shade mosaic points
        v_pos = (m_pos - np.array([target_x, target_y, 0.0], dtype=np.float32)) @ cam_rot
        v_nrm = m_nrm @ cam_rot
        light_dir = np.array([-0.42, 0.65, 0.63], dtype=np.float32)
        light_dir /= float(np.linalg.norm(light_dir))
        ndotl = np.abs(np.sum(v_nrm * light_dir, axis=-1))
        shade = 0.56 + 0.52 * ndotl
        shaded_col = np.clip(m_col * shade[:, None], 0.0, 1.0)

        # Perspective projection to pixel & grid coordinates
        cam_z = 9.8
        focal = 870.0 * zoom
        z_cam = cam_z - v_pos[:, 2]
        valid = z_cam > 0.5
        px = VIEW_W * 0.5 + (v_pos[valid, 0] / z_cam[valid]) * focal
        py = VIEW_H * 0.52 - (v_pos[valid, 1] / z_cam[valid]) * focal

        gc = (px / CELL_W).astype(np.int32)
        gr = (py / CELL_H).astype(np.int32)
        in_bounds = (gc >= 0) & (gc < GRID_COLS) & (gr >= 0) & (gr < GRID_ROWS)

        gc = gc[in_bounds]
        gr = gr[in_bounds]
        zz = z_cam[valid][in_bounds]
        cc = shaded_col[valid][in_bounds]
        mm = m_mat[valid][in_bounds]

        # Painter / z-buffer sort (far to near so closest point wins each cell)
        self.z_buf.fill(1e9)
        self.rgb_buf.fill(0.0)
        self.mat_buf.fill(0)
        self.hit_buf.fill(False)

        order_z = np.argsort(-zz)
        gr_s = gr[order_z]
        gc_s = gc[order_z]
        self.z_buf[gr_s, gc_s] = zz[order_z]
        self.rgb_buf[gr_s, gc_s] = cc[order_z]
        self.mat_buf[gr_s, gc_s] = mm[order_z]
        self.hit_buf[gr_s, gc_s] = True

        # Fill interior sub-cell gaps seamlessly during camera zoom-in without bloating outer edges
        if zoom > 1.22:
            passes = 2 if zoom > 1.85 else 1
            for _ in range(passes):
                empty = ~self.hit_buf
                if not np.any(empty):
                    break
                best_z = self.z_buf.copy()
                best_rgb = self.rgb_buf.copy()
                best_mat = self.mat_buf.copy()
                best_hit = self.hit_buf.copy()
                hit_count = np.zeros_like(self.hit_buf, dtype=np.int32)
                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    rz = np.roll(self.z_buf, (dr, dc), axis=(0, 1))
                    rh = np.roll(self.hit_buf, (dr, dc), axis=(0, 1))
                    if dr == 1:
                        rh[0, :] = False
                    elif dr == -1:
                        rh[-1, :] = False
                    if dc == 1:
                        rh[:, 0] = False
                    elif dc == -1:
                        rh[:, -1] = False
                    hit_count += rh
                    take = empty & rh & (rz < best_z)
                    if np.any(take):
                        rr = np.roll(self.rgb_buf, (dr, dc), axis=(0, 1))
                        rm = np.roll(self.mat_buf, (dr, dc), axis=(0, 1))
                        best_z[take] = rz[take]
                        best_rgb[take] = rr[take]
                        best_mat[take] = rm[take]
                        best_hit[take] = True
                interior = empty & (hit_count >= 2)
                self.z_buf[interior] = best_z[interior]
                self.rgb_buf[interior] = best_rgb[interior]
                self.mat_buf[interior] = best_mat[interior]
                self.hit_buf[interior] = best_hit[interior]

        # Vectorized glyph rasterization for occupied cells
        char_ids = self.mat_col_char[self.mat_buf, self.col_indices]
        glyph_masks = self.glyphs[char_ids]  # (99, 144, 8, 5)
        bg = np.where(self.hit_buf[..., None], self.rgb_buf * 205.0, 0.0)
        fg = np.where(self.hit_buf[..., None], np.clip(self.rgb_buf * 255.0 + 55.0, 0.0, 255.0), 0.0)

        cell_img = (
            bg[:, :, None, None, :] * (1.0 - glyph_masks[..., None])
            + fg[:, :, None, None, :] * glyph_masks[..., None]
        )
        canvas = cell_img.transpose(0, 2, 1, 3, 4).reshape(VIEW_H, VIEW_W, 3).astype(np.uint8)

        # Draw flying scatter assembly particles + butterfly sparkle dust
        fly_pos = cur_pos[flying]
        fly_col = col[flying] * prog[flying, None]
        if len(d_pos) > 0:
            spark_pos = np.concatenate([fly_pos, d_pos], axis=0)
            spark_col = np.concatenate([fly_col, d_col], axis=0)
        else:
            spark_pos = fly_pos
            spark_col = fly_col

        if len(spark_pos) > 0:
            sv = (spark_pos - np.array([target_x, target_y, 0.0], dtype=np.float32)) @ cam_rot
            sz = cam_z - sv[:, 2]
            sv_ok = sz > 0.5
            spx = (VIEW_W * 0.5 + (sv[sv_ok, 0] / sz[sv_ok]) * focal).astype(np.int32)
            spy = (VIEW_H * 0.52 - (sv[sv_ok, 1] / sz[sv_ok]) * focal).astype(np.int32)
            s_in = (spx >= 0) & (spx < VIEW_W - 1) & (spy >= 0) & (spy < VIEW_H - 1)
            spx, spy = spx[s_in], spy[s_in]
            sc = np.clip(spark_col[sv_ok][s_in] * 255.0, 0.0, 255.0).astype(np.uint8)
            canvas[spy, spx] = np.maximum(canvas[spy, spx], sc)
            canvas[spy, spx + 1] = np.maximum(canvas[spy, spx + 1], sc // 2)

        return cv2.cvtColor(canvas, cv2.COLOR_RGB2BGR)


class ScrollingCodePanel:
    """Renders the bottom live-typing / scrolling syntax-highlighted Python source code."""

    KEYWORDS = {
        "def", "for", "in", "if", "else", "elif", "return", "None", "True", "False",
        "and", "or", "not", "import", "from", "class",
    }

    def __init__(self, source_lines: list, start_line: int, label: str):
        self.label = label
        self.panel_h = FRAME_H - VIEW_H
        font_path = r"C:\Windows\Fonts\consola.ttf"
        if not os.path.exists(font_path):
            font_path = r"C:\Users\Lenovo\AppData\Roaming\Python\Python313\site-packages\matplotlib\mpl-data\fonts\ttf\DejaVuSansMono.ttf"
        self.font_label = ImageFont.truetype(font_path, 19)
        self.font_code = ImageFont.truetype(font_path, 13)

        self.line_h = 19
        self.code_top = 86
        self.vis_lines = (self.panel_h - self.code_top - 16) // self.line_h

        # Pre-render syntax-highlighted lines into an offscreen sheet
        self.sheet_h = max(self.panel_h, len(source_lines) * self.line_h + 40)
        sheet = Image.new("RGB", (FRAME_W, self.sheet_h), (0, 0, 0))
        draw = ImageDraw.Draw(sheet)

        self.line_end_x = []
        token_re = re.compile(r"(#.*$|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b|\"[^\"]*\"|'[^']*'|.)")

        for idx, (lineno, text) in enumerate(source_lines):
            y = idx * self.line_h
            draw.text((28, y), f"{lineno:>3d}", fill=(72, 72, 78), font=self.font_code)
            x = 104
            for tok in token_re.findall(text):
                if tok.startswith("#"):
                    c = (106, 153, 85)
                elif tok in self.KEYWORDS:
                    c = (197, 134, 192)
                elif tok.startswith(('"', "'")):
                    c = (206, 145, 120)
                elif re.fullmatch(r"\d+(?:\.\d+)?", tok):
                    c = (220, 185, 130)
                elif tok.isupper() and len(tok) > 1:
                    c = (120, 195, 245)
                elif re.fullmatch(r"[A-Za-z_]\w*", tok):
                    c = (212, 212, 216)
                else:
                    c = (165, 165, 172)
                draw.text((x, y), tok, fill=c, font=self.font_code)
                x += int(draw.textlength(tok, font=self.font_code))
            self.line_end_x.append(x)

        self.sheet_bgr = cv2.cvtColor(np.asarray(sheet, dtype=np.uint8), cv2.COLOR_RGB2BGR)
        self.num_lines = len(source_lines)

        # Pre-render static top header bar with label
        hdr = Image.new("RGB", (FRAME_W, self.code_top), (0, 0, 0))
        hdraw = ImageDraw.Draw(hdr)
        hdraw.text((34, 30), self.label, fill=(225, 225, 228), font=self.font_label)
        self.header_bgr = cv2.cvtColor(np.asarray(hdr, dtype=np.uint8), cv2.COLOR_RGB2BGR)

    def render(self, t: float) -> np.ndarray:
        """Return (panel_h, FRAME_W, 3) BGR image scrolled smoothly for time `t`."""
        panel = np.zeros((self.panel_h, FRAME_W, 3), dtype=np.uint8)
        panel[:self.code_top] = self.header_bgr

        # Active typing/scrolling line advances over the 15s timeline
        progress = min(1.0, max(0.0, t / (DURATION_S - 0.8)))
        active_f = progress * max(1, self.num_lines - 1)
        active_idx = min(self.num_lines - 1, int(active_f))

        # Keep active typing line comfortably within the lower-middle of the code view
        scroll_line = max(0.0, active_f - (self.vis_lines - 3))
        max_scroll = max(0.0, float(self.num_lines - self.vis_lines))
        scroll_line = min(scroll_line, max_scroll)
        src_y0 = int(scroll_line * self.line_h)

        avail_h = self.panel_h - self.code_top - 12
        src_y1 = min(self.sheet_h, src_y0 + avail_h)
        copy_h = src_y1 - src_y0
        if copy_h > 0:
            panel[self.code_top:self.code_top + copy_h] = self.sheet_bgr[src_y0:src_y1]

        # Slight top fade at the top line of scrolling code like an IDE viewport
        for fade_row in range(min(18, copy_h)):
            alpha = fade_row / 18.0
            panel[self.code_top + fade_row] = (
                panel[self.code_top + fade_row].astype(np.float32) * alpha
            ).astype(np.uint8)

        # Blinking white block cursor on the active line
        if int(t * 2.4) % 2 == 0:
            cy = self.code_top + int(active_idx * self.line_h - src_y0)
            cx = min(FRAME_W - 14, self.line_end_x[active_idx] + 2)
            if self.code_top <= cy < self.panel_h - 16:
                cv2.rectangle(panel, (cx, cy + 1), (cx + 7, cy + 14), (245, 245, 245), -1)

        return panel


def load_display_source_lines() -> list:
    """Load clean, wrapped source lines from this file for the bottom code panel."""
    path = os.path.abspath(__file__)
    with open(path, "r", encoding="utf-8") as fh:
        raw_lines = fh.read().splitlines()

    # Show the actual paper, ribbon, and red rose builder lines (just like the video!)
    start_idx = 0
    end_idx = len(raw_lines)
    for i, line in enumerate(raw_lines):
        if line.startswith("def build_paper("):
            start_idx = i
        elif line.startswith("def build_red_rose_bouquet("):
            end_idx = i + 25
            break

    wrapped = []
    max_chars = 66
    for lineno in range(start_idx + 1, min(end_idx, len(raw_lines)) + 1):
        line = raw_lines[lineno - 1]
        if len(line) <= max_chars:
            wrapped.append((lineno, line))
        else:
            indent = len(line) - len(line.lstrip(" "))
            pad = " " * (indent + 4)
            chunk = line
            first = True
            while chunk:
                limit = max_chars if first else max_chars - len(pad)
                part = chunk[:limit]
                wrapped.append((lineno if first else 0, part if first else pad + part))
                chunk = chunk[limit:]
                first = False
                if len(wrapped) > 120:
                    break
    # Replace continuation 0 lineno cleanly with blank visual spacing
    cleaned = []
    for ln, txt in wrapped:
        cleaned.append((ln if ln > 0 else 0, txt))
    return cleaned


class CleanCodePanel(ScrollingCodePanel):
    """Code panel hiding wrapped continuation line numbers cleanly."""

    def __init__(self, source_lines: list, label: str):
        super().__init__(source_lines, 0, label)
        # Re-blank '0' continuation line numbers
        font_path = r"C:\Windows\Fonts\consola.ttf"
        if not os.path.exists(font_path):
            font_path = r"C:\Users\Lenovo\AppData\Roaming\Python\Python313\site-packages\matplotlib\mpl-data\fonts\ttf\DejaVuSansMono.ttf"
        font_code = ImageFont.truetype(font_path, 13)
        for idx, (lineno, _) in enumerate(source_lines):
            if lineno == 0:
                y = idx * self.line_h
                self.sheet_bgr[y:y + self.line_h, 0:85] = 0
        _ = font_code


# ---------------------------------------------------------------------------
# Frame Assembly & MP4 / Live Window Runner
# ---------------------------------------------------------------------------

def render_frame(
    cloud: dict,
    butterfly: MorphoButterfly,
    mosaic: MosaicRenderer,
    code_panel: CleanCodePanel,
    t: float,
) -> np.ndarray:
    """Render one complete 720x1280 frame at timestamp `t`."""
    top = mosaic.render_view(cloud, butterfly, t)
    bot = code_panel.render(t)
    return np.vstack([top, bot])


def export_mp4(out_path: str, label: str):
    """Render and export the full 15-second 720x1280 @ 30 FPS MP4 video."""
    print("Building 3D Red Rose Bouquet...")
    cloud = build_red_rose_bouquet()
    print(f"Total 3D points: {len(cloud['pos']):,}")

    butterfly = MorphoButterfly()
    mosaic = MosaicRenderer()
    code_panel = CleanCodePanel(load_display_source_lines(), label=label)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    writer = cv2.VideoWriter(
        out_path,
        cv2.VideoWriter_fourcc(*"mp4v"),
        FPS,
        (FRAME_W, FRAME_H),
    )
    if not writer.isOpened():
        raise RuntimeError(f"Failed to open VideoWriter for {out_path}")

    t0 = time.perf_counter()
    for idx in range(TOTAL_FRAMES):
        t = idx / FPS
        frame = render_frame(cloud, butterfly, mosaic, code_panel, t)
        writer.write(frame)
        if (idx + 1) % 90 == 0 or idx == TOTAL_FRAMES - 1:
            print(f"Rendered {idx + 1}/{TOTAL_FRAMES} frames ({(idx + 1) / TOTAL_FRAMES * 100:.0f}%)")
    writer.release()
    print(f"Exported {out_path} in {time.perf_counter() - t0:.2f}s")


def run_interactive(label: str, out_path: str):
    """Play the 3D Red Rose Bouquet animation in a live resizable OpenCV window."""
    print("Building 3D Red Rose Bouquet...")
    cloud = build_red_rose_bouquet()
    print(f"Total 3D points: {len(cloud['pos']):,}")

    butterfly = MorphoButterfly()
    mosaic = MosaicRenderer()
    code_panel = CleanCodePanel(load_display_source_lines(), label=label)

    win = "Digital Red Rose Bouquet — Built Purely Out of Code"
    cv2.namedWindow(win, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(win, 540, 960)

    paused = False
    sim_t = 0.0
    last_wall = time.perf_counter()

    try:
        while True:
            now = time.perf_counter()
            dt = min(0.05, max(0.0, now - last_wall))
            last_wall = now

            if not paused:
                sim_t += dt
                if sim_t >= DURATION_S:
                    sim_t = 0.0
                    butterfly.dust.clear()

            frame = render_frame(cloud, butterfly, mosaic, code_panel, sim_t)
            cv2.imshow(win, frame)
            if cv2.getWindowProperty(win, cv2.WND_PROP_VISIBLE) < 1:
                break

            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            elif key == ord(" "):
                paused = not paused
            elif key == ord("r"):
                sim_t = 0.0
                butterfly.dust.clear()
            elif key == ord("s"):
                export_mp4(out_path, label)
    finally:
        cv2.destroyAllWindows()


def main():
    parser = argparse.ArgumentParser(description="3D Red Rose Bouquet (Code Mosaic)")
    parser.add_argument("--export", default="", help="Export MP4 directly to this file path")
    parser.add_argument("--label", default="red_roses.py", help="Header label above scrolling code")
    args = parser.parse_args()

    default_out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "red_rose_bouquet.mp4")
    if args.export:
        export_mp4(args.export, label=args.label)
    else:
        run_interactive(label=args.label, out_path=default_out)


if __name__ == "__main__":
    main()
