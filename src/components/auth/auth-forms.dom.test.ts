// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { ForgotPasswordForm } from "./forgot-password-form";
import { ResetPasswordForm } from "./reset-password-form";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
    createElement("a", { href }, children),
}));
vi.mock("@/actions/auth", () => ({
  signInWithPassword: vi.fn(),
  signUpWithPassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const forms: Array<[string, ComponentType<never>, object]> = [
  ["sign in", SignInForm as ComponentType<never>, { callbackUrl: "/" }],
  ["sign up", SignUpForm as ComponentType<never>, { callbackUrl: "/" }],
  ["forgot password", ForgotPasswordForm as ComponentType<never>, {}],
  ["reset password", ResetPasswordForm as ComponentType<never>, { token: "t" }],
];

describe("auth forms", () => {
  it.each(forms)(
    "%s posts, so a pre-hydration submit never puts the password in a GET URL",
    (_name, Form, props) => {
      act(() =>
        root.render(
          createElement(NextIntlClientProvider, {
            locale: "en",
            messages: en,
            children: createElement(Form, props as never),
          }),
        ),
      );
      const form = host.querySelector("form");
      expect(form).not.toBeNull();
      expect(form?.method).toBe("post");
    },
  );
});
