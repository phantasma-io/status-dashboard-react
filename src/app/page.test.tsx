import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "next-themes";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";

// The page inside the same theme provider as in layout.tsx.
const page = (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <Home />
  </ThemeProvider>
);

const fetchMock = vi.fn(async (input: string) => {
  const url = new URL(input, "http://localhost");
  const network = url.searchParams.get("network") ?? "mainnet";
  if (url.pathname === "/api/supply") {
    return Response.json({ network, supply: { soul: "1", kcal: "1" } });
  }
  // A network without nodes is enough: the page finishes loading at once.
  const counts = { hosts: 0, rpcs: 0, explorers: 0, pavillions: 0 };
  return Response.json({ network, defaultNetwork: "mainnet", counts, cards: [], maxHeight: null });
});

/**
 * Opens the page the way a browser does: the server HTML first, then React takes it over.
 * Returns the problems that React reports. The list keeps growing while the page works.
 */
function openPage(visit: { path: string; saved?: Record<string, string> }): string[] {
  // The server sees neither the address nor the storage, so its HTML is made while both are empty.
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  document.body.appendChild(container);

  window.history.replaceState(null, "", visit.path);
  for (const [key, value] of Object.entries(visit.saved ?? {})) {
    window.localStorage.setItem(key, value);
  }

  const problems: string[] = [];
  // React reports a different text or element here, and a different attribute in the console.
  vi.spyOn(console, "error").mockImplementation((message) => problems.push(String(message)));
  render(page, {
    container,
    hydrate: true,
    onRecoverableError: (error) => problems.push(String(error)),
  });
  return problems;
}

/** Returns the names of the network buttons that are drawn as selected. */
function selectedNetworks(): string[] {
  return ["Mainnet", "Testnet", "Devnet"].filter((name) =>
    screen.getByRole("button", { name }).className.includes("bg-primary")
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  // jsdom has no matchMedia, and next-themes asks it for the system theme.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("opening the dashboard from the server HTML", () => {
  it.each([
    { network: "Mainnet", path: "/?network=mainnet" },
    { network: "Testnet", path: "/?network=testnet" },
    { network: "Devnet", path: "/?network=devnet" },
  ])("shows $network from the address without a React error", async ({ network, path }) => {
    const problems = openPage({ path });

    // "Ready" appears after the data of the network has loaded.
    await screen.findByText("Ready");
    expect(screen.getByText(`Network: ${network}`)).toBeTruthy();
    expect(selectedNetworks()).toEqual([network]);
    expect(problems).toEqual([]);
  });

  it("shows the saved network when the address names none", async () => {
    const problems = openPage({ path: "/", saved: { "pha-dashboard-network": "devnet" } });

    await screen.findByText("Ready");
    expect(selectedNetworks()).toEqual(["Devnet"]);
    // The choice also goes into the address, so the link can be shared.
    expect(window.location.search).toBe("?network=devnet");
    expect(problems).toEqual([]);
  });

  it("shows the icon of the saved dark theme without a React error", async () => {
    const problems = openPage({ path: "/", saved: { theme: "dark" } });

    await screen.findByText("Ready");
    const icon = screen.getByRole("button", { name: "Toggle theme" }).querySelector("svg");
    expect(icon?.getAttribute("class")).toContain("lucide-sun");
    expect(problems).toEqual([]);
  });

  it("loads the network of the first click after a direct visit", async () => {
    openPage({ path: "/?network=testnet" });
    await screen.findByText("Ready");

    await userEvent.click(screen.getByRole("button", { name: "Devnet" }));

    await waitFor(() => expect(selectedNetworks()).toEqual(["Devnet"]));
    await screen.findByText("Ready");
    const requests = fetchMock.mock.calls.map(([input]) => input);
    expect(requests).toContain("/api/dashboard?network=devnet&lite=1");
    expect(requests).toContain("/api/supply?network=devnet");
  });
});
