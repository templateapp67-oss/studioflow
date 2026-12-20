import { cloneElement, isValidElement } from 'react';
import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  ReactElement,
  ReactNode,
} from 'react';
import StarBorder from './StarBorder';

type StarBorderWrapProps = {
  children: ReactNode;
  className?: string;
  radius?: number;
  color?: string;
  trailColor?: string;
  disabled?: boolean;
  style?: CSSProperties;
  /** Trigger props forwarded to the real link/button for HoverCard and keyboard support. */
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
  'aria-keyshortcuts'?: string;
  'data-nx-hover-card-trigger'?: string;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
};

/**
 * Gold animated outline for a primary action.
 * The child remains the native anchor/button so its navigation, keyboard
 * semantics, disabled state, and existing click handler are unchanged.
 *
 * Props injected by HoverCard are attached to that native child (not the
 * decorative span), so focus restoration, accessibility state and navigation
 * continue to target the actual interactive element.
 */
export function StarBorderWrap({
  children,
  className = '',
  radius = 12,
  color = '#D6B36A',
  trailColor = '#FFF0C4',
  disabled = false,
  style,
  'aria-expanded': ariaExpanded,
  'aria-controls': ariaControls,
  'aria-keyshortcuts': ariaKeyshortcuts,
  'data-nx-hover-card-trigger': hoverCardTrigger,
  onFocus,
  onBlur,
  onKeyDown,
  onClick,
}: StarBorderWrapProps) {
  const nativeChild = isValidElement(children) ? children as ReactElement<any> : null;
  const nativeProps = nativeChild?.props ?? {};
  const decoratedChild = nativeChild
    ? cloneElement(nativeChild, {
        ...(ariaExpanded !== undefined ? { 'aria-expanded': ariaExpanded } : {}),
        ...(ariaControls !== undefined ? { 'aria-controls': ariaControls } : {}),
        ...(ariaKeyshortcuts !== undefined ? { 'aria-keyshortcuts': ariaKeyshortcuts } : {}),
        ...(hoverCardTrigger !== undefined ? { 'data-nx-hover-card-trigger': hoverCardTrigger } : {}),
        ...(onFocus ? {
          onFocus: (event: FocusEvent<HTMLElement>) => {
            nativeProps.onFocus?.(event);
            if (!event.defaultPrevented) onFocus(event);
          },
        } : {}),
        ...(onBlur ? {
          onBlur: (event: FocusEvent<HTMLElement>) => {
            nativeProps.onBlur?.(event);
            if (!event.defaultPrevented) onBlur(event);
          },
        } : {}),
        ...(onKeyDown ? {
          onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
            nativeProps.onKeyDown?.(event);
            if (!event.defaultPrevented) onKeyDown(event);
          },
        } : {}),
        ...(onClick ? {
          onClick: (event: MouseEvent<HTMLElement>) => {
            nativeProps.onClick?.(event);
            if (!event.defaultPrevented) onClick(event);
          },
        } : {}),
      })
    : children;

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
      {decoratedChild}
    </StarBorder>
  );
}

export default StarBorderWrap;
