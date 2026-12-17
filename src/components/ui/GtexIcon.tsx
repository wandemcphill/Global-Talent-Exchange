import React from 'react';

export type GtexIconName =
  | 'soccer-ball'
  | 'stadium'
  | 'trophy'
  | 'buildings'
  | 'users-three'
  | 'user-circle'
  | 'briefcase'
  | 'chart-line-up'
  | 'shield-star'
  | 'graduation-cap'
  | 'chats-circle'
  | 'newspaper'
  | 'airplane-tilt'
  | 'video-camera'
  | 'play'
  | 'pause'
  | 'fast-forward'
  | 'arrow-counter-clockwise'
  | 'speaker-high'
  | 'speaker-slash'
  | 'eye'
  | 'cube'
  | 'map-trifold'
  | 'crown'
  | 'coins'
  | 'check-circle'
  | 'warning-circle'
  | 'x'
  | 'caret-down'
  | 'caret-up'
  | 'sun'
  | 'moon'
  | 'lightning'
  | 'handshake'
  | 'flag'
  | 'globe-hemisphere-west'
  | 't-shirt'
  | 'medal'
  | 'lock-simple'
  | 'sliders-horizontal'
  | 'broadcast'
  | 'paper-plane-tilt';

export interface GtexIconProps {
  name: GtexIconName;
  weight?: 'regular' | 'fill';
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Pure WOFF2 icon component backed strictly by @phosphor-icons/web font glyphs.
 * Emits zero vector markup or inline vector data URIs anywhere in the DOM.
 */
export const GtexIcon: React.FC<GtexIconProps> = ({
  name,
  weight = 'regular',
  size = 16,
  className = '',
  label,
}) => {
  const prefix = weight === 'fill' ? 'ph-fill' : 'ph';
  return (
    <i
      className={`${prefix} ph-${name} inline-block leading-none select-none shrink-0 ${className}`}
      style={{ fontSize: `${size}px` }}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
};
