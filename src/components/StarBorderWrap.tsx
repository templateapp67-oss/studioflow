import type { CSSProperties, ReactNode } from 'react';
import StarBorder from './StarBorder';

type StarBorderWrapProps = {
  children: ReactNode;
  className?: string;
  radius?: number;
  color?: string;
  trailColor?: string;
  disabled?: boolean;
  style?: CSSProperties;
};

/**
 * Gold animated outline for a primary action.
 * The child remains the native anchor/button so its navigation, keyboard
 * semantics, disabled state, and existing click handler are unchanged.
 */
export function StarBorderWrap({
  children,
  className = '',
  radius = 12,
  color = '#D6B36A',
  trailColor = '#FFF0C4',
  disabled = false,
  style,
}: StarBorderWrapProps) {
  return (
    <StarBorder
      as="span"
      className={['nx-star-border-wrap', className].filter(Boolean).join(' ')}
      color={color}
      trailColor={trailColor}
      duration={4}
      direction="clockwise"
      stars={1}
      trailLength={0.3}
      thickness={1}
      radius={radius}
      glow={0.55}
      hover={disabled ? 'none' : 'lap'}
      sparkle={false}
      clickPulse={!disabled}
      theme="dark"
      backgroundColor="transparent"
      textColor="inherit"
      borderColor="rgba(214, 179, 106, 0.32)"
      style={{
        padding: 0,
        background: 'transparent',
        color: 'inherit',
        borderRadius: `${radius}px`,
        ...style,
      }}
    >
      {children}
    </StarBorder>
  );
}

export default StarBorderWrap;
