const PATHS: Record<string, string> = {
  editor: 'M4 4h16v16H4z M12 4v16 M7 8h2 M7 12h2 M15 8h2 M15 12h2',
  learn: 'M12 3l10 5-10 5L2 8z M6 11v5c3 3 9 3 12 0v-5 M22 8v6',
  library: 'M4 4h4v16H4z M10 4h4v16h-4z M16 5l4-1 2 15-4 1z',
  generate: 'M13 2L4 14h6l-1 8 9-12h-6z',
  settings: 'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M14 5h4v4h-4z M6 15h4v4H6z',
  open: 'M3 6h6l2 2h10v11H3z',
  save: 'M5 3h12l4 4v14H3V3z M7 3v6h9V3 M7 21v-7h10v7',
  copy: 'M8 8h12v12H8z M16 8V4H4v12h4',
  wand: 'M4 20L16 8 M14 4v2 M20 10h2 M19 4l-1.5 1.5 M9 6l1 1 M18 14l1 1',
  compress: 'M4 10h6V4 M20 10h-6V4 M4 14h6v6 M20 14h-6v6',
  swap: 'M7 4L3 8l4 4 M3 8h14 M17 12l4 4-4 4 M21 16H7',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14',
  plus: 'M12 5v14 M5 12h14',
  play: 'M7 4l13 8-13 8z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z M12 9a3 3 0 100 6 3 3 0 000-6z',
  download: 'M12 3v12 M7 11l5 5 5-5 M4 20h16',
  upload: 'M12 16V4 M7 8l5-5 5 5 M4 20h16',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4',
};

export function Icon({ name }: { name: keyof typeof PATHS | string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
