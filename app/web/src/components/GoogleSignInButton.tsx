import googleLogo from '../assets/google-g.png';

interface GoogleSignInButtonProps {
  onClick: () => void;
}

// Logo, font, colors, type size and spacing are fixed by Google, not by our tokens:
// https://developers.google.com/identity/branding-guidelines
export function GoogleSignInButton({ onClick }: GoogleSignInButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-10 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl border border-[#747775] bg-white px-[11px] font-[family-name:Google_Sans_Variable,var(--font-sans)] text-body-sm font-medium text-[#1f1f1f] hover:bg-[#f2f2f2]"
    >
      <img src={googleLogo} alt="" className="h-5 w-5" />
      Sign in with Google
    </button>
  );
}
