import React from 'react';
import { FittingType } from '../types/duct';

interface FittingGlyphProps {
  type: FittingType | string;
  className?: string;
}

/**
 * Compact monochrome engineering SVG silhouettes modeled after CAD/CAM duct icons
 * so operators can identify and click fittings instantly in the Service Browser.
 */
export const FittingGlyph: React.FC<FittingGlyphProps> = ({
  type,
  className = 'w-6 h-5',
}) => {
  const stroke = 'currentColor';
  switch (type) {
    case 'Straight Duct':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 6h18v10H3z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M3 6l4-3h18l-4 3M25 3v10l-4 3" stroke={stroke} strokeWidth="1.2" opacity="0.7" strokeLinejoin="round" />
        </svg>
      );
    case 'Radius Elbow':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M4 17V10a7 7 0 0 1 7-7h12v7H13a2 2 0 0 0-2 2v5H4z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'Mitered Elbow':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M5 17V8l5-5h13v7H13l-1 1v6H5z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M5 8l7 3M10 3l2 8" stroke={stroke} strokeWidth="1.1" opacity="0.6" />
        </svg>
      );
    case 'Transition':
    case 'Concentric Reducer':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 3h4l14 4h4v6h-4L7 17H3V3z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M7 3v14M21 7v6" stroke={stroke} strokeWidth="1" opacity="0.55" />
        </svg>
      );
    case 'Eccentric Reducer':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 4h4l14 6h4v6H3V4z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M7 4v12M21 10v6" stroke={stroke} strokeWidth="1" opacity="0.55" />
        </svg>
      );
    case 'Square-to-Round':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 4h5v12H3z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
          <ellipse cx="22" cy="10" rx="3" ry="5" stroke={stroke} strokeWidth="1.5" />
          <path d="M8 4l14 1M8 16l14-1" stroke={stroke} strokeWidth="1.3" />
        </svg>
      );
    case 'Offset':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M2 11h5l9-7h10v6h-8l-9 7H2v-6z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'Branch / Shoe':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 11h22v6H3z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M9 11l3-8h7l-2 8" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'End Cap':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="4" width="16" height="12" stroke={stroke} strokeWidth="1.5" />
          <path d="M6 4l16 12M22 4L6 16" stroke={stroke} strokeWidth="1" opacity="0.5" />
        </svg>
      );
    case 'Round Straight':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <ellipse cx="6" cy="10" rx="3" ry="6" stroke={stroke} strokeWidth="1.5" />
          <path d="M6 4h16a3 6 0 0 1 0 12H6" stroke={stroke} strokeWidth="1.5" />
          <path d="M12 4.3c1.5 2 1.5 9.4 0 11.4M17 4.3c1.5 2 1.5 9.4 0 11.4" stroke={stroke} strokeWidth="1" opacity="0.5" />
        </svg>
      );
    case 'Round Elbow':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M5 17V10a7 7 0 0 1 7-7h10" stroke={stroke} strokeWidth="1.5" />
          <path d="M11 17v-5a2 2 0 0 1 2-2h9" stroke={stroke} strokeWidth="1.5" />
          <ellipse cx="8" cy="17" rx="3" ry="1.3" stroke={stroke} strokeWidth="1.3" />
          <ellipse cx="22" cy="6.5" rx="1.6" ry="3.5" stroke={stroke} strokeWidth="1.3" />
        </svg>
      );
    case 'Round Reducer':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <ellipse cx="6" cy="10" rx="3" ry="6" stroke={stroke} strokeWidth="1.5" />
          <ellipse cx="23" cy="10" rx="2" ry="3.5" stroke={stroke} strokeWidth="1.5" />
          <path d="M6 4l17 2.5M6 16l17-2.5" stroke={stroke} strokeWidth="1.4" />
        </svg>
      );
    case 'Round Tee / Lateral':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 10h22M3 16h22" stroke={stroke} strokeWidth="1.5" />
          <path d="M11 10V3h6v7" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'Round Saddle Tap':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <path d="M3 15c5-4 17-4 22 0" stroke={stroke} strokeWidth="1.5" />
          <path d="M10 12.5V4h8v8.5" stroke={stroke} strokeWidth="1.5" />
          <ellipse cx="14" cy="4" rx="4" ry="1.4" stroke={stroke} strokeWidth="1.2" />
        </svg>
      );
    case 'Round End Cap':
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <circle cx="14" cy="10" r="6.5" stroke={stroke} strokeWidth="1.5" />
          <circle cx="14" cy="10" r="3" stroke={stroke} strokeWidth="1" opacity="0.55" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 28 20" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="3" width="20" height="14" rx="1.5" stroke={stroke} strokeWidth="1.5" />
          <path d="M4 8h20M11 8v9" stroke={stroke} strokeWidth="1.1" opacity="0.6" />
        </svg>
      );
  }
};
