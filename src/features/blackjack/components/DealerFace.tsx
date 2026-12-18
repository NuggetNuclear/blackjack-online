/** Ink and paint cels in the original 512 × 512 coordinates of each pose.
 * The laughing cat already has both eyes closed, the wink only needs one lid. */
const faces = {
  deal: {
    eyes: [[277, 165, 34, 51, -5], [364, 171, 27, 44, 12]],
    cheek: 'M249 214 Q287 243 327 234 Q358 249 371 223 L369 246 L326 282 Q302 298 278 279Z',
    mouth: 'translate(307 249) rotate(6)',
  },
  wink: {
    eyes: [[227, 161, 34, 52, 6]],
    cheek: 'M195 213 Q237 240 275 239 L319 230 L318 251 L265 290 Q238 296 220 272Z',
    mouth: 'translate(254 249) rotate(9)',
  },
  think: {
    eyes: [[200, 184, 29, 31, 17], [300, 211, 37, 18, -10]],
    cheek: 'M210 252 Q232 246 249 257 L247 269 L212 278Z',
    mouth: 'translate(230 259) scale(.56 .52)',
  },
  shock: {
    eyes: [[230, 162, 36, 54, -9], [314, 157, 26, 50, -8]],
    cheek: 'M232 246 L289 227 L312 249 L302 294 L293 303 L268 300 L243 307Z',
    mouth: 'translate(274 263) rotate(-7) scale(.71 1.07)',
  },
  laugh: {
    eyes: [],
    cheek: 'M198 171 Q237 200 278 186 L330 175 L289 284 Q261 303 234 273Z',
    mouth: 'translate(259 221) scale(1.05 1.55)',
  },
  nervous: {
    eyes: [[232, 177, 35, 46, 17], [311, 191, 26, 45, 12]],
    cheek: 'M178 255 Q188 218 246 245 L303 260 L306 298 L282 302 L247 285 L192 295Z',
    mouth: 'translate(241 266) rotate(10)',
  },
} as const;

export type DealerPose = keyof typeof faces;

export default function DealerFace({ pose }: { pose: DealerPose }) {
  const face = faces[pose];
  return (
    <svg viewBox="0 0 512 512" fill="#ffebd0" aria-hidden className="dealer-face">
      {face.eyes.map(([x, y, rx, ry, angle]) => (
        <g key={x} transform={`translate(${x} ${y}) rotate(${angle}) scale(${rx / 35} ${ry / 50})`}>
          <g className="lid-half">
            <path d="M-35 2 C-37 -66 35 -69 35 2 Q0 -10 -35 2" />
            <path d="M-35 2 Q0 -16 35 2 Q0 -4 -35 2" fill="#170f0c" />
          </g>
          <g className="lid-shut">
            <ellipse rx="35" ry="51" />
            <path d="M-35 15 Q-5 41 35 13 Q3 59 -35 15" fill="#170f0c" />
          </g>
        </g>
      ))}
      {(pose === 'think' || pose === 'nervous') && (
        <g className="speech-cel" data-mouth="open">
          <path d={face.cheek} />
          <g transform={face.mouth}>
            <path fill="#130c09" d="M-34 0 Q-13 -26 36 -6 Q24 26 -2 25 Q-33 21 -34 0" />
            <path fill="#fa4435" d="M-20 14 Q-9 0 15 14 Q-3 26 -20 14" />
          </g>
        </g>
      )}
      <g className="speech-cel" data-mouth="closed">
        <path d={face.cheek} />
        <path transform={face.mouth} d={pose === 'think' || pose === 'nervous' || pose === 'shock'
          ? 'M-38 10 Q0 -24 38 10 Q0 -9 -38 10'
          : 'M-50 -16 Q0 20 50 -16 Q0 38 -50 -16'} fill="#130c09" />
      </g>
      <g className="speech-cel" data-mouth="round">
        <path d={face.cheek} />
        <g transform={face.mouth}>
          <ellipse cy="9" rx="19" ry="24" fill="#130c09" />
          <path d="M-13 21 Q1 6 13 22 Q0 36 -13 21" fill="#fa4435" />
        </g>
      </g>
      <g className="speech-cel" data-mouth="wide">
        <path d={face.cheek} />
        <g transform={face.mouth}>
          <path d="M-46 -8 Q0 1 45 -8 Q22 30 -7 26 Q-38 23 -46 -8" fill="#130c09" />
          <path d="M-37 -3 Q0 5 35 -3 L26 7 Q0 14 -31 6" />
          <path d="M-18 20 Q-9 10 11 18 Q0 25 -18 20" fill="#fa4435" />
        </g>
      </g>
    </svg>
  );
}
