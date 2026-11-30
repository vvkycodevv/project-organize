import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import logoMark from '../assets/icons/logo-mark.svg';
import searchIcon from '../assets/icons/search.svg';
import settingsIcon from '../assets/icons/settings.svg';
import settingsIconActive from '../assets/icons/settings-active.svg';
import { APP_NAME } from '../config';
import { useStore } from '../state/store';
import { signOut } from '../state/account';
import { DocMenu } from '../screens/doc/shared';
import './TopBar.css';

export type TopBarCurrent = 'dashboard' | 'timeline' | 'search' | 'settings' | 'none';

export function LogoMark({ size = 36 }: { size?: number }) {
  return <img className="logo-mark" src={logoMark} alt="" width={size} height={size} />;
}

export function Brand({ to }: { to?: string }) {
  const inner = (
    <>
      <LogoMark />
      <span className="brand__name">{APP_NAME}</span>
    </>
  );
  return to ? (
    <Link to={to} className="brand" aria-label={`${APP_NAME}, go to dashboard`}>
      {inner}
    </Link>
  ) : (
    <span className="brand">{inner}</span>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'ME';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Top Bar (76:2626). Current = Dashboard / Timeline / Search / Settings / None. */
export function TopBar({ current }: { current: TopBarCurrent }) {
  const userName = useStore((s) => s.settings.userName);
  const tabs = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ l: number; r: number } | null>(null);

  useLayoutEffect(() => {
    const el = tabs.current?.querySelector<HTMLElement>('.view-switch__tab[aria-current="page"]');
    if (!el || (current !== 'dashboard' && current !== 'timeline')) {
      setIndicator(null);
      return;
    }
    const track = tabs.current!.clientWidth - 8;
    const l = el.offsetLeft - 4;
    setIndicator({ l, r: track - l - el.offsetWidth });
  }, [current]);

  return (
    <header className="topbar">
      <Brand to="/dashboard" />
      <span className="topbar__spacer" />
      <nav className="view-switch" ref={tabs} aria-label="Main views">
        {indicator && <span className="view-switch__indicator" style={{ '--l': `${indicator.l}px`, '--r': `${indicator.r}px` } as CSSProperties} />}
        <NavLink to="/dashboard" className="view-switch__tab" aria-current={current === 'dashboard' ? 'page' : undefined}>
          Dashboard
        </NavLink>
        <NavLink to="/timeline" className="view-switch__tab" aria-current={current === 'timeline' ? 'page' : undefined}>
          Timeline
        </NavLink>
      </nav>
      <Link
        to="/search"
        className={`topbar__search${current === 'search' ? ' topbar__search--on' : ''}`}
        aria-label="Search documents"
        aria-current={current === 'search' ? 'page' : undefined}
      >
        <img src={searchIcon} alt="" width={18} height={18} />
        <span>Search documents</span>
      </Link>
      <Link
        to="/settings"
        className={`topbar__settings${current === 'settings' ? ' topbar__settings--on' : ''}`}
        aria-label="Settings"
        aria-current={current === 'settings' ? 'page' : undefined}
      >
        <img src={current === 'settings' ? settingsIconActive : settingsIcon} alt="" width={20} height={20} />
      </Link>
      <AccountMenu name={userName} />
    </header>
  );
}

/** Avatar with the account menu: who is signed in, Settings, Sign out. */
function AccountMenu({ name }: { name: string }) {
  const navigate = useNavigate();
  const email = useStore((s) => s.account?.email ?? '');
  const short = initials(name);
  return (
    <DocMenu
      trigger={short}
      triggerClass="topbar__avatar"
      triggerLabel={`${short}, account menu${name ? `, ${name}` : ''}`}
      menuLabel="Account"
      align="end"
      header={
        <>
          <span className="docmenu__header-name">{name || 'Signed in'}</span>
          {email && <span className="docmenu__header-meta">{email}</span>}
        </>
      }
      items={[
        { value: 'settings', label: 'Settings' },
        { value: 'signout', label: 'Sign out' },
      ]}
      onSelect={(v) => {
        if (v === 'settings') navigate('/settings');
        if (v === 'signout') {
          // Same render for the sign-out and the route change, so no blank frame in between.
          signOut();
          navigate('/', { replace: true, flushSync: true });
        }
      }}
    />
  );
}

/** Sign-in and setup screens only show the logo. */
export function BrandBar() {
  return (
    <header className="topbar topbar--brand">
      <Brand />
    </header>
  );
}
