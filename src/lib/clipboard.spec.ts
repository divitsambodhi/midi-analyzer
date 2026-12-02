import { afterEach, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";

afterEach(() => vi.unstubAllGlobals());
it.each(["success","reject","missing","insecure","denied"])("copies with %s clipboard", async scenario => {
  const writeText = vi.fn(async () => { if (scenario === "reject") throw Error(); });
  vi.stubGlobal("window", {isSecureContext: scenario !== "insecure"});
  vi.stubGlobal("navigator", {clipboard: scenario === "missing" ? undefined : {writeText}});
  const area = {value:"", style:{}, focus:vi.fn(), select:vi.fn(), setSelectionRange:vi.fn(), remove:vi.fn()};
  const execCommand = vi.fn(() => scenario !== "denied");
  if (scenario === "denied") writeText.mockRejectedValueOnce(Error());
  vi.stubGlobal("document", {createElement:()=>area, body:{appendChild:vi.fn()}, execCommand});
  expect(await copyText("A B")).toBe(scenario !== "denied");
  if (scenario === "success") {
    expect(writeText).toHaveBeenCalledWith("A B");
    expect(execCommand).not.toHaveBeenCalled();
  } else {
    if (scenario === "insecure") expect(writeText).not.toHaveBeenCalled();
    expect(area.value).toBe("A B");
    expect(area.focus).toHaveBeenCalled();
    expect(area.setSelectionRange).toHaveBeenCalledWith(0,3);
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(area.remove).toHaveBeenCalled();
  }
});
