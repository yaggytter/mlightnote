import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SoundFontDownloadError } from "../../services/audio/soundFontAsset";
import { HighQualitySynthToggle, type HighQualitySynthControl } from "./HighQualitySynthToggle";

const control = (over: Partial<HighQualitySynthControl> = {}): HighQualitySynthControl => ({
  downloadBytes: 32_319_396,
  isLoaded: () => false,
  enable: vi.fn(async () => true),
  disable: vi.fn(),
  ...over,
});
const toggle = () => screen.getByRole("button", { name: "高音質シンセ" });
const accept = () => screen.getByText("読み込んで使う");

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

// Ontology: actionTypes.setHighQualitySynth
describe("HighQualitySynthToggle", () => {
  it("REQ-023 setHighQualitySynth: explains the download and the memory, and loads only after consent", async () => {
    const c = control();
    render(<HighQualitySynthToggle control={c} />);
    fireEvent.click(toggle());
    expect(screen.getByRole("dialog")).toHaveTextContent("約 33 MB の通信が発生します");
    expect(screen.getByRole("dialog")).toHaveTextContent("メモリを多く使います");
    expect(c.enable).not.toHaveBeenCalled();

    await act(async () => fireEvent.click(accept()));
    expect(c.enable).toHaveBeenCalledWith(true, expect.any(Function));
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("REQ-023 setHighQualitySynth: stays off when the user declines", () => {
    const c = control();
    render(<HighQualitySynthToggle control={c} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByText("キャンセル"));
    expect(c.enable).not.toHaveBeenCalled();
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the dialog's keys from the playback shortcuts", () => {
    const onKey = vi.fn();
    window.addEventListener("keydown", onKey);
    render(<HighQualitySynthToggle control={control()} />);
    fireEvent.click(toggle());
    fireEvent.keyDown(accept(), { code: "Space" });
    window.removeEventListener("keydown", onKey);
    expect(onKey).not.toHaveBeenCalled();
  });

  it("does not ask again once loaded", async () => {
    const c = control({ isLoaded: () => true });
    render(<HighQualitySynthToggle control={c} />);
    await act(async () => fireEvent.click(toggle()));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
  });

  it("shows progress, and switching off gives the load up", async () => {
    const c = control({
      enable: vi.fn((_consented: boolean, onProgress: (ratio: number) => void) => {
        onProgress(0.42);
        return new Promise<boolean>(() => {});
      }),
    });
    render(<HighQualitySynthToggle control={c} />);
    fireEvent.click(toggle());
    await act(async () => fireEvent.click(accept()));
    expect(screen.getByText("読み込み中 42%")).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(c.disable).toHaveBeenCalled();
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
  });

  it.each([
    [new SoundFontDownloadError("404"), "ダウンロードできませんでした"],
    [new Error("no AudioWorklet"), "このブラウザで高音質シンセを開始できませんでした"],
  ])("REQ-022 setHighQualitySynth: gives the reason when loading fails, and turns itself off (%s)", async (failure, reason) => {
    render(<HighQualitySynthToggle control={control({ enable: async () => Promise.reject(failure) })} />);
    fireEvent.click(toggle());
    await act(async () => fireEvent.click(accept()));
    expect(screen.getByRole("alert")).toHaveTextContent("内蔵シンセで再生します");
    expect(screen.getByRole("alert")).toHaveTextContent(reason);
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
  });

  it("REQ-022 setHighQualitySynth: cannot be chosen on a site without the SoundFont", () => {
    render(<HighQualitySynthToggle control={control({ downloadBytes: null })} />);
    expect(toggle()).toBeDisabled();
    expect(screen.getByText("音源なし")).toBeInTheDocument();
  });
});
