import { motion, useReducedMotion } from "framer-motion";
import { GearSix } from "@phosphor-icons/react/dist/csr/GearSix";
import { Button } from "./core/Button";
import { shadeTokens } from "../theme";

export interface HomeGreetingUser {
  name?: string | null;
  login?: string | null;
}

export interface HomeGreetingProps {
  user: HomeGreetingUser | null | undefined;
  upsyConnected: boolean;
  onOpenUpsySettings: () => void;
}

/**
 * Derives the signed-in user's first name from Starfall's github.user profile.
 * Never hard-codes a name; returns "" when unavailable so the UI renders "Hello".
 */
export function deriveFirstName(user: HomeGreetingUser | null | undefined): string {
  const fullName = user?.name?.trim();
  if (fullName) {
    const first = fullName.split(/\s+/)[0];
    if (first) return first;
  }
  const login = user?.login?.trim();
  return login || "";
}

/**
 * Gemini-style personal home greeting for the Starfall home screen.
 * Styled strictly with Shade-DS tokens, Button clone, and Motion (reduced-motion safe).
 */
export function HomeGreeting({
  user,
  upsyConnected,
  onOpenUpsySettings,
}: HomeGreetingProps) {
  const reducedMotion = useReducedMotion();
  const firstName = deriveFirstName(user);
  const greetingText = firstName ? `Hello, ${firstName}` : "Hello";

  return (
    <motion.div
      layout={!reducedMotion}
      className="empty-state home-greeting"
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : { duration: shadeTokens.Time["3x"] / 1000, ease: [0.22, 1, 0.36, 1] }
      }
    >
      <h1 className="home-greeting-title">{greetingText}</h1>
      <p className="empty-sub">Talk or type. I remember and act for you.</p>
      {!upsyConnected && (
        <div className="home-greeting-actions">
          <Button
            type="button"
            variant="outline"
            size="M"
            customRadius={shadeTokens.Radius.Full}
            onClick={onOpenUpsySettings}
          >
            <GearSix size={16} weight="regular" aria-hidden="true" />
            <span>Connect Upsy in Settings</span>
          </Button>
        </div>
      )}
    </motion.div>
  );
}
