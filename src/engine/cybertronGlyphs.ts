type GlyphStroke = ReadonlyArray<readonly [number, number]>;
type GlyphDot = readonly [number, number, number]; // x, y, radius

interface CybertronGlyphDef {
  strokes: ReadonlyArray<GlyphStroke>;
  dots?: ReadonlyArray<GlyphDot>;
}

/**
 * 24 intricate angular Cybertronian script glyphs in [-1, 1] local space.
 * Inspired by ancient-futuristic Cybertronian calligraphy: sharp hooked strokes,
 * asymmetric spires, split chevrons, and micro-node punctuation dots.
 */
const CYBERTRON_GLYPHS: ReadonlyArray<CybertronGlyphDef> = [
  // 0: Twin-spire Prime crest
  {
    strokes: [
      [[-0.85, 0.72], [-0.38, -0.82], [0, -0.22], [0.42, -0.82], [0.85, 0.72]],
      [[-0.36, 0.3], [0, 0.8], [0.36, 0.3]],
    ],
    dots: [[0, -0.62, 0.1]],
  },
  // 1: Hooked cyber-blade + baseline
  {
    strokes: [
      [[-0.78, -0.78], [0.52, -0.78], [0.82, -0.2], [0.12, -0.2], [0.12, 0.82]],
      [[-0.78, 0.32], [-0.24, 0.32], [-0.24, 0.82], [0.78, 0.82]],
    ],
    dots: [[-0.52, -0.28, 0.09]],
  },
  // 2: Split chevron spine
  {
    strokes: [
      [[-0.82, -0.75], [0, -0.15], [0.82, -0.75]],
      [[0, -0.15], [0, 0.85]],
      [[-0.58, 0.42], [-0.22, 0.2], [0.22, 0.2], [0.58, 0.42]],
    ],
    dots: [[0, -0.68, 0.09]],
  },
  // 3: Interlocking Cybertronian brackets
  {
    strokes: [
      [[-0.8, -0.82], [-0.22, -0.82], [-0.22, 0.82], [-0.8, 0.82]],
      [[0.8, -0.58], [0.18, -0.58], [0.58, 0.08], [0.18, 0.82], [0.8, 0.82]],
      [[-0.22, 0], [0.24, 0]],
    ],
  },
  // 4: Notched hexagonal conduit
  {
    strokes: [
      [[-0.62, -0.84], [-0.86, 0], [-0.42, 0.84], [0.48, 0.84], [0.86, 0.05]],
      [[0.22, -0.84], [0.22, 0.22], [-0.36, 0.22]],
    ],
    dots: [[0.65, -0.58, 0.09]],
  },
  // 5: Stepped energon Z-rune
  {
    strokes: [
      [[-0.84, -0.76], [0.76, -0.76], [-0.76, 0.76], [0.84, 0.76]],
      [[0.34, -0.22], [0.82, -0.22], [0.82, 0.34]],
      [[-0.82, -0.3], [-0.82, 0.22]],
    ],
  },
  // 6: Triple cyber-tines
  {
    strokes: [
      [[-0.74, -0.85], [-0.74, 0.38], [-0.14, 0.85]],
      [[0, -0.85], [0, 0.52]],
      [[0.74, -0.85], [0.74, 0.38], [0.14, 0.85]],
      [[-0.74, -0.25], [0.74, -0.25]],
    ],
  },
  // 7: Hooked crystal diamond
  {
    strokes: [
      [[0, -0.88], [0.82, 0], [0, 0.88], [-0.56, 0.26]],
      [[-0.82, -0.36], [0, -0.36], [0, 0.36]],
    ],
    dots: [[0.36, 0, 0.09]],
  },
  // 8: Forked Iacon transceiver
  {
    strokes: [
      [[-0.68, -0.84], [-0.2, -0.14], [0.2, -0.14], [0.68, -0.84]],
      [[0, -0.14], [0, 0.86]],
      [[-0.78, 0.84], [-0.26, 0.38], [0.78, 0.38]],
    ],
    dots: [[0, -0.66, 0.09]],
  },
  // 9: Broken orbital chamber
  {
    strokes: [
      [[-0.82, -0.22], [-0.82, -0.82], [0.82, -0.82], [0.82, 0.82], [-0.82, 0.82]],
      [[-0.32, -0.32], [0.32, -0.32], [0.32, 0.36]],
    ],
    dots: [[-0.32, 0.32, 0.09]],
  },
  // 10: Vector arrow split
  {
    strokes: [
      [[-0.84, 0.14], [0, -0.84], [0.84, 0.14]],
      [[-0.44, 0.14], [-0.44, 0.84]],
      [[0.44, 0.14], [0.44, 0.84]],
      [[-0.18, 0.52], [0.18, 0.52]],
    ],
  },
  // 11: Angular scythe rune
  {
    strokes: [
      [[-0.76, -0.78], [0.66, -0.78], [0.66, -0.1], [-0.26, -0.1], [-0.26, 0.84]],
      [[0.2, 0.34], [0.78, 0.84]],
    ],
    dots: [[-0.68, 0.44, 0.09]],
  },
  // 12: Dual chevrons + anchor bar
  {
    strokes: [
      [[-0.78, -0.78], [0, -0.26], [0.78, -0.78]],
      [[-0.78, 0.08], [0, 0.58], [0.78, 0.08]],
      [[-0.62, 0.86], [0.62, 0.86]],
    ],
  },
  // 13: Slanted energon lattice
  {
    strokes: [
      [[-0.74, -0.84], [-0.18, 0.84]],
      [[0.18, -0.84], [0.74, 0.84]],
      [[-0.86, -0.22], [0.86, -0.22]],
      [[-0.56, 0.34], [0.56, 0.34]],
    ],
  },
  // 14: Asymmetric Archive key
  {
    strokes: [
      [[-0.8, -0.8], [-0.8, 0.8], [0.14, 0.8]],
      [[-0.8, 0], [0.76, 0], [0.76, -0.66], [0.16, -0.66]],
      [[0.52, 0.34], [0.52, 0.84]],
    ],
    dots: [[0.14, 0.42, 0.09]],
  },
  // 15: Shield wedge
  {
    strokes: [
      [[-0.76, -0.76], [0.76, -0.76], [0.5, 0.34], [0, 0.86], [-0.5, 0.34], [-0.76, -0.76]],
      [[0, -0.76], [0, 0.24]],
    ],
    dots: [[0, 0.5, 0.09]],
  },
  // 16: Cyber delta hook
  {
    strokes: [
      [[-0.8, 0.76], [0, -0.86], [0.8, 0.76], [0.16, 0.76]],
      [[-0.4, 0.16], [0.4, 0.16]],
    ],
    dots: [[-0.22, 0.76, 0.09]],
  },
  // 17: Twin mirrored spurs
  {
    strokes: [
      [[-0.72, -0.84], [-0.72, 0.1], [0.72, 0.1], [0.72, 0.84]],
      [[0, -0.84], [0, 0.84]],
      [[-0.72, 0.54], [-0.3, 0.84]],
      [[0.3, -0.84], [0.72, -0.54]],
    ],
  },
  // 18: Angled stasis capsule
  {
    strokes: [
      [[-0.36, -0.86], [0.46, -0.86], [0.86, -0.24], [0.36, 0.86], [-0.46, 0.86], [-0.86, 0.24]],
      [[-0.28, -0.34], [0.28, 0.34]],
    ],
  },
  // 19: Circuit trident
  {
    strokes: [
      [[-0.76, -0.84], [-0.3, -0.2], [0.3, -0.2], [0.76, -0.84]],
      [[-0.3, -0.2], [-0.3, 0.84]],
      [[0.3, -0.2], [0.3, 0.84]],
      [[0, -0.84], [0, 0.36]],
    ],
  },
  // 20: Matrix-gate split frame
  {
    strokes: [
      [[-0.84, -0.5], [-0.45, -0.84], [0.45, -0.84], [0.84, -0.5]],
      [[-0.84, 0.5], [-0.45, 0.84], [0.45, 0.84], [0.84, 0.5]],
      [[-0.42, 0], [0.42, 0]],
    ],
    dots: [[-0.72, 0, 0.09], [0.72, 0, 0.09]],
  },
  // 21: Calligraphic Cyber-tail
  {
    strokes: [
      [[-0.82, -0.68], [-0.15, -0.68], [0.22, -0.15], [0.82, -0.15]],
      [[0.22, -0.15], [-0.42, 0.82], [0.58, 0.82]],
    ],
    dots: [[0.56, -0.68, 0.09]],
  },
  // 22: Vector Sigma node
  {
    strokes: [
      [[0, -0.86], [0.74, -0.34], [0.42, 0.62], [-0.42, 0.62], [-0.74, -0.34], [0, -0.86]],
      [[-0.3, -0.1], [0, 0.24], [0.3, -0.1]],
    ],
    dots: [[0, -0.4, 0.09]],
  },
  // 23: Stepped Cybertronian wing
  {
    strokes: [
      [[-0.84, 0.8], [-0.84, -0.35], [-0.2, -0.84], [0.84, -0.84]],
      [[-0.38, 0.8], [-0.38, 0], [0.36, 0], [0.84, 0.48]],
    ],
    dots: [[0.52, -0.44, 0.09]],
  },
];

export const CYBERTRON_GLYPH_COUNT = CYBERTRON_GLYPHS.length;

/**
 * Draws an intricate Cybertronian script glyph centered at (0, 0) in active canvas transform.
 * Supports non-uniform width/height for elongated calligraphic ring inscriptions.
 */
export function drawCybertronGlyph(
  ctx: CanvasRenderingContext2D,
  glyphIndex: number,
  halfWidth: number,
  halfHeight: number = halfWidth,
): void {
  const idx =
    ((glyphIndex % CYBERTRON_GLYPHS.length) + CYBERTRON_GLYPHS.length) %
    CYBERTRON_GLYPHS.length;
  const glyph = CYBERTRON_GLYPHS[idx];

  ctx.beginPath();
  for (const stroke of glyph.strokes) {
    if (stroke.length === 0) continue;
    ctx.moveTo(stroke[0][0] * halfWidth, stroke[0][1] * halfHeight);
    for (let i = 1; i < stroke.length; i++) {
      ctx.lineTo(stroke[i][0] * halfWidth, stroke[i][1] * halfHeight);
    }
  }
  ctx.stroke();

  if (glyph.dots) {
    const prevFill = ctx.fillStyle;
    ctx.fillStyle = ctx.strokeStyle;
    for (const [dx, dy, r] of glyph.dots) {
      ctx.beginPath();
      ctx.arc(dx * halfWidth, dy * halfHeight, Math.max(0.8, r * Math.min(halfWidth, halfHeight)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = prevFill;
  }
}
