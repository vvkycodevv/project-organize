import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Input';
import { BrandBar } from '../components/TopBar';
import { Owl } from '../components/Owl/Owl';
import { APP_NAME } from '../config';
import { DEMO_MODULES } from '../state/demo';
import { signIn, signUp } from '../state/account';
import { useStore } from '../state/store';
import { useRouteFocus, useScreenTitle } from '../lib/useScreenFocus';
import flightPaths from '../assets/icons/welcome-flight-paths.svg';
import './Auth.css';

/*
 * The illustration (file tiles, dashed flight paths, owl) is drawn on a fixed 918 x 600
 * stage, as in Figma 2.1 (Illustration 62:2423), and scaled down as one piece when the
 * card gets smaller. Caption and module chips stay at their real size below it.
 */
const STAGE_W = 918;
const STAGE_H = 600;

const FILES: { kind: string; color: string; left: number; top: number }[] = [
  { kind: 'PDF', color: 'var(--module-itprb)', left: 139, top: 121 },
  { kind: 'PPTX', color: 'var(--module-prg)', left: 309, top: 71 },
  { kind: 'DOCX', color: 'var(--module-math)', left: 519, top: 91 },
  { kind: 'MD', color: 'var(--module-acct)', left: 689, top: 161 },
];

function useStageScale() {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      setScale(Math.max(0.3, Math.min(1, width / STAGE_W, height / STAGE_H)));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, scale] as const;
}

type Mode = 'signin' | 'signup';
const MODES: { id: Mode; label: string }[] = [
  { id: 'signin', label: 'Sign in' },
  { id: 'signup', label: 'Create account' },
];

/** 2.0 Sign in / Create account. Nothing is validated yet: any input starts onboarding with an empty library. */
export function Auth() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get('mode') === 'signup' ? 'signup' : 'signin';
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [stageRef, scale] = useStageScale();
  const rootRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const signedIn = useStore((s) => !!s.account);
  const onboarded = useStore((s) => s.onboarded);
  const uid = useId();
  useScreenTitle(mode === 'signup' ? 'Create account' : 'Sign in');
  useRouteFocus('/', rootRef);

  if (signedIn && !busy) return <Navigate to={onboarded ? '/dashboard' : '/setup'} replace />;

  const setMode = (m: Mode) => setParams(m === 'signup' ? { mode: 'signup' } : {}, { replace: true });

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? MODES.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const j = (next + MODES.length) % MODES.length;
    setMode(MODES[j].id);
    tabRefs.current[j]?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // Both start a new, empty library and go through onboarding.
    if (mode === 'signup') await signUp(name, email);
    else await signIn(email);
    navigate('/setup', { replace: true });
  };

  const panelId = `${uid}-panel`;
  return (
    <div className="auth" ref={rootRef} tabIndex={-1}>
      <div className="auth__brand">
        <BrandBar />
      </div>

      <main className="auth__main">
        <section className="auth__intro" aria-labelledby="auth-title">
          <div className="auth__hero">
            <h1 className="auth__title" id="auth-title">
              Your semester,
              <br />
              sorted
            </h1>
            <p className="auth__text">
              Drop in slides, notes and readings. They land in the right module, by date, and stay on your own computer.
            </p>
          </div>

          <div className="auth__form-wrap">
            <div className="segmented auth__tabs" role="tablist" aria-label={`${APP_NAME} account`}>
              {MODES.map((m, i) => (
                <button
                  key={m.id}
                  ref={(el) => {
                    tabRefs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${uid}-${m.id}`}
                  aria-selected={mode === m.id}
                  aria-controls={panelId}
                  tabIndex={mode === m.id ? 0 : -1}
                  className={`segmented__item${mode === m.id ? ' segmented__item--on' : ''}`}
                  onClick={() => setMode(m.id)}
                  onKeyDown={(e) => onTabKey(e, i)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <form className="auth__form" id={panelId} role="tabpanel" aria-labelledby={`${uid}-${mode}`} onSubmit={submit} noValidate>
              {mode === 'signup' && (
                <Field label="Name">
                  {(id) => <Input id={id} name="name" autoComplete="name" placeholder="First and last name" value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
              )}
              <Field label={mode === 'signup' ? 'University email' : 'Email'}>
                {(id) => (
                  <Input
                    id={id}
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete={mode === 'signup' ? 'email' : 'username'}
                    placeholder="name@stud.hslu.ch"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Password">
                {(id) => (
                  <Input
                    id={id}
                    name="password"
                    type="password"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                )}
              </Field>
              <Button variant="primary" type="submit" className="auth__submit" disabled={busy} aria-busy={busy || undefined}>
                {busy ? (mode === 'signup' ? 'Creating account…' : 'Signing in…') : mode === 'signup' ? 'Create account' : 'Sign in'}
              </Button>
            </form>
            <p className="auth__note">Nothing is uploaded. Each sign-in starts with an empty library.</p>
          </div>
        </section>

        <figure className="auth__card">
          <div className="auth__stage-wrap" ref={stageRef} aria-hidden="true">
            <div className="auth__stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
              <img className="auth__paths" src={flightPaths} alt="" width={820} height={800} />
              {FILES.map((f) => (
                <span key={f.kind} className="auth__file" style={{ left: f.left, top: f.top, '--file': f.color } as CSSProperties}>
                  {f.kind}
                </span>
              ))}
              <div className="auth__owl">
                <Owl mood="hungry" size={300} />
              </div>
            </div>
          </div>
          <figcaption className="auth__caption">Sorted by module, date and title</figcaption>
          <ul className="auth__shelf" aria-label="Example modules">
            {DEMO_MODULES.map((m) => (
              <li key={m.code} className="auth__chip" style={{ '--chip': m.color } as CSSProperties}>
                <span className="auth__chip-dot" aria-hidden="true" />
                {m.code}
              </li>
            ))}
          </ul>
        </figure>
      </main>
    </div>
  );
}
