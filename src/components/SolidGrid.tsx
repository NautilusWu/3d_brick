import { tr } from '../i18n/language';
import { solidParams, SOLIDS, solidTypes, type SolidType } from '../geometry/profiles';
import { addObject } from '../scene/store';

const icons: Record<SolidType, string> = {
  rounded: 'M10 5H26Q32 5 32 11V21Q32 27 26 27H10Q4 27 4 21V11Q4 5 10 5Z',
  dome: 'M3 21a15 15 0 0 1 30 0Q18 29 3 21Z',
  oval: 'M2 16a16 10 0 1 0 32 0a16 10 0 1 0-32 0',
  capsule: 'M5 16L19 4A8 8 0 0 1 30 16L16 28A8 8 0 0 1 5 16Z',
  ring: 'M4 16a14 13 0 1 0 28 0a14 13 0 1 0-28 0M11 16a7 6 0 1 0 14 0a7 6 0 1 0-14 0',
  tube: 'M5 8C5 0 31 0 31 8V24C31 31 5 31 5 24ZM10 8a8 3 0 1 0 16 0a8 3 0 1 0-16 0',
  frustum: 'M11 6C11 2 25 2 25 6L33 24C33 31 3 31 3 24Z',
  triangle: 'M2 26L14 5L34 26Z',
  wedge: 'M2 27V21L33 5V27Z',
  trapezoid: 'M2 26L11 6H25L34 26Z',
  arch: 'M4 28V16a14 14 0 1 1 28 0V28H25V16a7 7 0 1 0-14 0V28Z',
  elbow: 'M3 28V22Q3 4 22 4H32V14H22Q13 14 13 23V28Z',
  polygon: 'M4 17L10 5H26L32 17L26 28H10Z',
  star: 'M18 2L23 11L34 13L26 20L28 30L18 25L8 30L10 20L2 13L13 11Z',
  gear: 'M14 2H22L23 6L28 5L32 11L29 15L33 19L29 25L24 24L22 30H14L12 25L7 26L3 19L7 16L3 12L7 5L13 7ZM13 16a5 5 0 1 0 10 0a5 5 0 1 0-10 0',
};

export function SolidGrid({ onAdded }: { onAdded?: () => void }) {
  return (
    <div className="shape-grid solid-grid">
      {solidTypes.map((type) => (
        <button
          className="shape-btn"
          key={type}
          onClick={() => {
            if (addObject('solid', { params: solidParams(type) })) onAdded?.();
          }}
        >
          <svg width="36" height="32" viewBox="0 0 36 32" aria-hidden>
            <path d={icons[type]} fillRule="evenodd" />
          </svg>
          {tr(SOLIDS[type][0])}
        </button>
      ))}
    </div>
  );
}
