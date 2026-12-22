// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { NewPasswordField } from "../components/auth/NewPasswordField";
import { getAppStrings } from "../lib/i18n";

afterEach(cleanup);

const labels = getAppStrings("en");

function Form() {
  const [value, setValue] = useState("");
  return <NewPasswordField labels={labels} label={labels.password} value={value} onChange={setValue} />;
}

describe("choosing a password", () => {
  it("says how strong it is as it is typed", () => {
    render(<Form />);
    const field = screen.getByLabelText("Password") as HTMLInputElement;
    expect(screen.getByRole("status").textContent).toBe("Password strength: –");
    fireEvent.change(field, { target: { value: "abc" } });
    expect(screen.getByRole("status").textContent).toBe("Password strength: Weak");
    fireEvent.change(field, { target: { value: "sunnyRain#42x" } });
    expect(screen.getByRole("status").textContent).toBe("Password strength: Strong");
  });

  it("shows what is typed only while it is asked to", () => {
    render(<Form />);
    const field = screen.getByLabelText("Password") as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(field.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(field.type).toBe("password");
  });
});
