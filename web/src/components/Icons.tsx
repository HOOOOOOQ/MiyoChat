// Ikon SVG inline (gaya stroke 1.8) agar tidak menambah dependensi.
// Semua ikon orisinal dan sederhana; ukuran mengikuti font-size (em).

import type { SVGProps } from 'react';

type Props = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 20, children, ...props }: Props & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const ChatIcon = (p: Props) => (
  <Base {...p}>
    <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4.2 3.2A.8.8 0 0 1 4.5 18.6V16A2.5 2.5 0 0 1 4 14.5Z" />
  </Base>
);

export const SearchIcon = (p: Props) => (
  <Base {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </Base>
);

export const SendIcon = (p: Props) => (
  <Base {...p}>
    <path d="M4.5 12 20 5l-6.2 15-2.6-6.4Z" />
  </Base>
);

export const SettingsIcon = (p: Props) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.4-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.4l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z" />
  </Base>
);

export const QrIcon = (p: Props) => (
  <Base {...p}>
    <rect x="4" y="4" width="6" height="6" rx="1.4" />
    <rect x="14" y="4" width="6" height="6" rx="1.4" />
    <rect x="4" y="14" width="6" height="6" rx="1.4" />
    <path d="M14 14h3v3h-3zM19 19h1M19 14h1v1" />
  </Base>
);

export const PhoneIcon = (p: Props) => (
  <Base {...p}>
    <rect x="7" y="2.5" width="10" height="19" rx="2.6" />
    <path d="M10.5 5.5h3M11 18.5h2" />
  </Base>
);

export const LaptopIcon = (p: Props) => (
  <Base {...p}>
    <rect x="3.5" y="5" width="17" height="11" rx="2" />
    <path d="M2 19.5h20" />
  </Base>
);

export const LockIcon = (p: Props) => (
  <Base {...p}>
    <rect x="5" y="10.5" width="14" height="9.5" rx="2.4" />
    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  </Base>
);

export const CheckIcon = (p: Props) => (
  <Base {...p}>
    <path d="m5 12.5 4.5 4.5L19 7" />
  </Base>
);

export const DoubleCheckIcon = (p: Props) => (
  <Base {...p}>
    <path d="m2.5 12.5 4 4L15 8" />
    <path d="m11 15.5 2 2L21.5 8" />
  </Base>
);

export const ClockIcon = (p: Props) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Base>
);

export const AlertIcon = (p: Props) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 8v5M12 16.2v.3" />
  </Base>
);

export const PaperclipIcon = (p: Props) => (
  <Base {...p}>
    <path d="M20 11.5 12 19.5a4.5 4.5 0 0 1-6.4-6.4l8.1-8.1a3 3 0 1 1 4.3 4.3l-8.1 8.1a1.5 1.5 0 0 1-2.1-2.1l7.4-7.4" />
  </Base>
);

export const DownloadIcon = (p: Props) => (
  <Base {...p}>
    <path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
  </Base>
);

export const ImageIcon = (p: Props) => (
  <Base {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.6" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4.5 17 5-4.5 4 3.5 3-2.5 3 3" />
  </Base>
);

export const LogoutIcon = (p: Props) => (
  <Base {...p}>
    <path d="M14.5 8V5.5A2.5 2.5 0 0 0 12 3H6.5A2.5 2.5 0 0 0 4 5.5v13A2.5 2.5 0 0 0 6.5 21H12a2.5 2.5 0 0 0 2.5-2.5V16" />
    <path d="M9.5 12H21M17.5 8.5 21 12l-3.5 3.5" />
  </Base>
);

export const PaletteIcon = (p: Props) => (
  <Base {...p}>
    <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-1 2-2 0-1.4-1-1.6-1-2.8 0-1 .8-1.7 1.9-1.7H17A3.5 3.5 0 0 0 20.5 10C20.5 6.4 16.7 3.5 12 3.5Z" />
    <circle cx="7.8" cy="10" r="1" />
    <circle cx="12" cy="7.2" r="1" />
    <circle cx="16" cy="9" r="1" />
  </Base>
);

export const ShieldIcon = (p: Props) => (
  <Base {...p}>
    <path d="M12 3.5 19.5 6v6c0 4.4-3.1 7.7-7.5 9-4.4-1.3-7.5-4.6-7.5-9V6Z" />
    <path d="m9 12 2.2 2.2L15.5 10" />
  </Base>
);

export const BackIcon = (p: Props) => (
  <Base {...p}>
    <path d="M15 5.5 8.5 12 15 18.5" />
  </Base>
);

export const CloseIcon = (p: Props) => (
  <Base {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Base>
);

export const PlusIcon = (p: Props) => (
  <Base {...p}>
    <path d="M12 5v14M5 12h14" />
  </Base>
);
