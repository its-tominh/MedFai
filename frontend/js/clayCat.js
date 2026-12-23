// Mèo đất nặn áo blouse cho màn tổng kết: cùng hình với mascot-doctor.svg nhưng tách thành từng lớp SVG chồng lên nhau.
// Mỗi lớp chỉ vẽ (kèm đổ bóng) một lần rồi chuyển động bằng transform/opacity của phần tử HTML, nên máy yếu vẫn mượt.
// Nội dung là SVG tĩnh viết trong code, màu lấy từ token trong :root; chuyển động nằm ở style.css mục 10.

const DEFS = `<defs>
<radialGradient id="clay-w" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="var(--surface-solid)"/><stop offset=".62" stop-color="var(--surface-solid)"/><stop offset="1" stop-color="var(--cat-cream)"/></radialGradient><radialGradient id="clay-f" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="var(--surface-solid)"/><stop offset=".62" stop-color="var(--cat-cream)"/><stop offset="1" stop-color="var(--cat-shade)"/></radialGradient><radialGradient id="clay-o" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="var(--cat-orange-light)"/><stop offset=".62" stop-color="var(--cat-orange)"/><stop offset="1" stop-color="var(--cat-orange)"/></radialGradient><radialGradient id="clay-d" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="var(--cat-dark)"/><stop offset=".62" stop-color="var(--cat-darker)"/><stop offset="1" stop-color="var(--cat-darker)"/></radialGradient><radialGradient id="clay-s" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="var(--cat-scrub-light)"/><stop offset=".62" stop-color="var(--cat-scrub)"/><stop offset="1" stop-color="var(--cat-scrub)"/></radialGradient><radialGradient id="clay-e" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="var(--cat-eye)"/><stop offset=".62" stop-color="var(--cat-pupil)"/><stop offset="1" stop-color="var(--cat-pupil)"/></radialGradient>
<filter id="clay-c" filterUnits="userSpaceOnUse" x="-20" y="-20" width="290" height="340"><feGaussianBlur in="SourceAlpha" stdDeviation="6" result="b"/><feOffset in="b" dx="-6" dy="-8" result="o1"/><feComposite in="SourceAlpha" in2="o1" operator="out" result="s1"/><feFlood flood-color="var(--text)" flood-opacity="0.26"/><feComposite in2="s1" operator="in" result="sh"/><feOffset in="b" dx="5" dy="6" result="o2"/><feComposite in="SourceAlpha" in2="o2" operator="out" result="s2"/><feFlood flood-color="var(--surface-solid)" flood-opacity="0.6"/><feComposite in2="s2" operator="in" result="hi"/><feGaussianBlur in="SourceAlpha" stdDeviation="5"/><feOffset dy="6" result="d0"/><feFlood flood-color="var(--cat-ink)" flood-opacity=".16"/><feComposite in2="d0" operator="in" result="ds"/><feMerge><feMergeNode in="ds"/><feMergeNode in="SourceGraphic"/><feMergeNode in="sh"/><feMergeNode in="hi"/></feMerge></filter><filter id="clay-g" filterUnits="userSpaceOnUse" x="-20" y="-20" width="290" height="340"><feGaussianBlur in="SourceAlpha" stdDeviation="6" result="b"/><feOffset in="b" dx="-6" dy="-8" result="o1"/><feComposite in="SourceAlpha" in2="o1" operator="out" result="s1"/><feFlood flood-color="var(--text)" flood-opacity="0.3"/><feComposite in2="s1" operator="in" result="sh"/><feOffset in="b" dx="5" dy="6" result="o2"/><feComposite in="SourceAlpha" in2="o2" operator="out" result="s2"/><feFlood flood-color="var(--surface-solid)" flood-opacity="0.22"/><feComposite in2="s2" operator="in" result="hi"/><feGaussianBlur in="SourceAlpha" stdDeviation="5"/><feOffset dy="6" result="d0"/><feFlood flood-color="var(--cat-ink)" flood-opacity=".16"/><feComposite in2="d0" operator="in" result="ds"/><feMerge><feMergeNode in="ds"/><feMergeNode in="SourceGraphic"/><feMergeNode in="sh"/><feMergeNode in="hi"/></feMerge></filter>
<filter id="clay-t" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="1.6"/><feOffset dy="2" result="d"/><feFlood flood-color="var(--cat-ink)" flood-opacity=".25"/><feComposite in2="d" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<clipPath id="clay-h"><path d="M120 34C168 34 198 60 198 100C198 139 166 160 120 160C74 160 42 139 42 100C42 60 72 34 120 34Z"/></clipPath>
<clipPath id="clay-b"><path d="M120 146C160 146 182 168 188 206C192 236 192 262 186 276L54 276C48 262 48 236 52 206C58 168 80 146 120 146Z"/></clipPath></defs>`;

const TAIL = `<g filter="url(#clay-g)"><path d="M180 258C214 258 226 232 220 204" fill="none" stroke="url(#clay-o)" stroke-width="20" stroke-linecap="round"/><path d="M222 213L219 201" fill="none" stroke="var(--cat-darker)" stroke-width="20" stroke-linecap="round"/></g>`;

const TORSO = `<g filter="url(#clay-c)"><ellipse cx="92" cy="276" rx="26" ry="12" fill="url(#clay-f)"/><ellipse cx="148" cy="276" rx="26" ry="12" fill="url(#clay-f)"/></g>
<g filter="url(#clay-c)"><path d="M120 146C160 146 182 168 188 206C192 236 192 256 186 270C168 276 146 270 120 270C94 270 72 276 54 270C48 256 48 236 52 206C58 168 80 146 120 146Z" fill="url(#clay-w)"/></g>
<g clip-path="url(#clay-b)"><path d="M88 140L120 222L152 140Z" fill="url(#clay-s)"/><path d="M103 150L120 178L137 150Z" fill="var(--cat-cream)"/>
<path d="M120 220V272" stroke="var(--text)" stroke-opacity=".28" stroke-width="2.2"/></g>
<g filter="url(#clay-t)"><path d="M84 152L74 178L90 184L84 194L120 224C108 200 98 178 95 150Z" fill="var(--surface-solid)"/><path d="M156 152L166 178L150 184L156 194L120 224C132 200 142 178 145 150Z" fill="var(--surface-solid)"/></g>
<g fill="var(--silver-line)"><circle cx="127" cy="236" r="3.4"/><circle cx="127" cy="254" r="3.4"/></g>
<path d="M92 156C90 190 100 196 100 208M148 156C152 178 146 190 146 202" fill="none" stroke="var(--cat-darker)" stroke-width="5" stroke-linecap="round"/>
<g filter="url(#clay-t)"><circle cx="100" cy="215" r="9.5" fill="var(--cat-dark)"/><circle cx="100" cy="215" r="6" fill="var(--silver-bg)"/></g>
<g filter="url(#clay-t)"><path d="M142 226h29v20q0 6-6 6h-17q-6 0-6-6z" fill="var(--surface-solid)"/><rect x="149" y="216" width="4.5" height="17" rx="2" fill="var(--cat-orange)"/><rect x="157" y="218" width="4.5" height="15" rx="2" fill="var(--cat-scrub)"/><path d="M142 227h29" stroke="var(--silver-line)" stroke-width="2.4"/></g>`;

const HEART = `<path d="M156.5 247c-7-4.5-7-10-3.2-10 1.8 0 2.7 1.2 3.2 2.300.5-1.1 1.4-2.3 3.2-2.3 3.8 0 3.8 5.5-3.2 10z" fill="var(--cat-nose)"/>`;

const ARM_UP = `<g><g filter="url(#clay-c)"><circle cx="216" cy="144" r="15" fill="url(#clay-f)"/><path d="M178 184C196 184 208 174 213 160" fill="none" stroke="var(--surface-solid)" stroke-width="27" stroke-linecap="round"/></g><path d="M200 153Q211 164 226 160" fill="none" stroke="var(--silver-line)" stroke-width="2.6" stroke-linecap="round"/><g fill="var(--cat-nose)"><ellipse cx="217" cy="144" rx="5" ry="4"/><circle cx="209" cy="137" r="2.2"/><circle cx="216" cy="134" r="2.2"/><circle cx="223" cy="137" r="2.2"/></g></g>`;

const ARM_DOWN = `<g filter="url(#clay-c)"><path d="M64 178C44 190 38 214 44 234" fill="none" stroke="var(--surface-solid)" stroke-width="27" stroke-linecap="round"/><circle cx="46" cy="243" r="14" fill="url(#clay-f)"/></g><path d="M31 233Q44 239 58 232" fill="none" stroke="var(--silver-line)" stroke-width="2.6" stroke-linecap="round"/>`;

const HEAD = `<g filter="url(#clay-g)"><path d="M52 78C42 46 44 20 54 14C64 10 90 26 104 46Z" fill="url(#clay-o)"/><path d="M188 78C198 46 196 20 186 14C176 10 150 26 136 46Z" fill="url(#clay-d)"/></g>
<path d="M60 58C56 42 57 30 61 27C66 25 78 34 86 44Z" fill="var(--cat-nose)" opacity=".75"/><path d="M180 58C184 42 183 30 179 27C174 25 162 34 154 44Z" fill="var(--cat-nose)" opacity=".75"/>
<g filter="url(#clay-g)"><path d="M120 34C168 34 198 60 198 100C198 139 166 160 120 160C74 160 42 139 42 100C42 60 72 34 120 34Z" fill="url(#clay-f)"/><g clip-path="url(#clay-h)"><ellipse cx="62" cy="54" rx="44" ry="34" fill="url(#clay-o)"/><ellipse cx="178" cy="54" rx="43" ry="33" fill="url(#clay-d)"/></g></g>
<g fill="var(--cat-nose)" opacity=".45"><ellipse cx="68" cy="121" rx="12" ry="7"/><ellipse cx="172" cy="121" rx="12" ry="7"/></g>
<path d="M113 114q7-4 14 0q0 6-7 9q-7-3-7-9z" fill="var(--cat-nose)"/><path d="M120 123q-3 8-12 5M120 123q3 8 12 5" fill="none" stroke="var(--cat-ink)" stroke-width="2.8" stroke-linecap="round"/>`;

const EYES = `<g><ellipse cx="88" cy="103" rx="10" ry="12" fill="url(#clay-e)"/><ellipse cx="152" cy="103" rx="10" ry="12" fill="url(#clay-e)"/><g fill="var(--surface-solid)"><circle cx="91.5" cy="98" r="3.6"/><circle cx="155.5" cy="98" r="3.6"/><circle cx="85" cy="108" r="1.7"/><circle cx="149" cy="108" r="1.7"/></g></g>`;

const EYES_HAPPY = '<path d="M77 106q11-15 22 0M141 106q11-15 22 0" fill="none" stroke="var(--cat-ink)" stroke-width="5" stroke-linecap="round"/>';

const layer = (name, art) => `<svg class="clay-layer clay-${name}" viewBox="0 0 240 290" focusable="false">${art}</svg>`;

// `cheer`: giơ hai tay ăn mừng; ngược lại một tay buông, một tay vẫy động viên.
export function clayCat({ cheer }) {
  const root = document.createElement('div');
  root.className = 'clay-doctor';
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'Mèo tam thể mặc áo blouse trắng');
  const leftArm = cheer ? `<g transform="matrix(-1 0 0 1 240 0)">${ARM_UP}</g>` : ARM_DOWN;
  root.innerHTML = `<svg class="clay-defs" width="0" height="0" focusable="false">${DEFS}</svg>
    ${layer('tail', TAIL)}${layer('torso', TORSO)}${layer('heart', HEART)}
    ${layer('arm-left', leftArm)}${layer('arm-right', ARM_UP)}
    <div class="clay-layer clay-head-group">${layer('head', HEAD)}${layer('eyes', EYES)}${layer('eyes-happy', EYES_HAPPY)}</div>`;
  return root;
}
