// Original line illustration for the journal's welcome panel.
export function mindArt() {
  const outline = 'M174 252 C170 231 159 216 145 204 C115 181 101 153 107 117 C112 76 144 39 188 30 C227 22 270 35 295 64 C315 88 319 117 314 143 L332 171 Q336 179 325 183 L313 186 L314 201 Q314 207 305 209 L301 225 Q298 238 281 238 L252 235 L246 265 Z';
  let contours = '';
  for (let i = 0; i < 17; i++) {
    const x = 115 + i * 4.3, y = 49 + i * 4.4;
    contours += `<path d="M ${x} 168 C ${x-22} ${y+54}, ${x+12} ${y-10}, 222 ${y} S 316 ${y+55}, 294 151 S 249 197, 233 221 S 181 218, ${x} 168 Z"/>`;
  }
  let rings = '';
  for (let i = 0; i < 8; i++) rings += `<ellipse cx="220" cy="143" rx="${145+i*13}" ry="${119+i*12}" transform="rotate(-19 220 143)"/>`;
  return `<svg class="hero-art" viewBox="0 0 440 290" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs><clipPath id="head-clip"><path d="${outline}"/></clipPath></defs>
    <g fill="none" stroke="currentColor" stroke-width=".8" opacity=".26">${rings}</g>
    <path d="${outline}" fill="currentColor" fill-opacity=".035" stroke="currentColor" stroke-width="1.7"/>
    <g clip-path="url(#head-clip)" fill="none" stroke="currentColor" stroke-width="1.05" opacity=".78">${contours}
      <path d="M131 93 Q165 110 176 140 T224 178 M146 70 Q179 91 193 122 T249 157 M202 38 Q198 69 225 89 T283 120 M155 194 Q187 182 210 200 T265 209"/>
    </g>
    <g fill="currentColor"><circle cx="151" cy="93" r="3"/><circle cx="195" cy="123" r="3.5"/><circle cx="247" cy="157" r="3"/><circle cx="224" cy="89" r="2.6"/><circle cx="177" cy="141" r="2.5"/></g>
    <g stroke="currentColor" stroke-width="1" opacity=".55"><path d="M63 60h17m-8-8v16M369 218h15m-7-7v14"/><circle cx="364" cy="61" r="3" fill="none"/></g>
  </svg>`;
}
