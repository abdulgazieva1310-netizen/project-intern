import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../App.tsx";
import { AuthProvider } from "../context/AuthContext.tsx";
import { ThemeProvider } from "../context/ThemeContext.tsx";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function renderVacancySearch() {
  return render(
    <ThemeProvider>
      <AuthProvider initialSession={{ authenticated: false, user: null }}>
        <MemoryRouter initialEntries={["/vacancies?q=QA"]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe("vacancy search Jooble eligibility", () => {
  it.each([
    ["unsupported country", "Uzbekistan", "Almaty"],
    ["unsupported city", "Kazakhstan", "Tashkent"],
  ])("hides Jooble section and empty-state guidance for an %s", async (_name, country, city) => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).startsWith("/api/vacancies/jooble/")) {
        throw new Error("Unsupported location must not start a Jooble request");
      }
      return jsonResponse({
        count: 0,
        page: 1,
        page_size: 20,
        next: null,
        previous: null,
        results: [],
        jooble_available: true,
      });
    });

    renderVacancySearch();
    expect(await screen.findByText(/Use Search external vacancies to explore external opportunities\./)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Country"), { target: { value: country } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: city } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    expect(await screen.findByText("No matching vacancies on InternRadar.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Discover more opportunities" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Use Search external vacancies to explore external opportunities\./)).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => String(input).startsWith("/api/vacancies/jooble/"))).toBe(false);
    fetchMock.mockRestore();
  });

  it("keeps Jooble guidance for a supported Kazakhstan country-wide search", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).startsWith("/api/vacancies/jooble/")) {
        return jsonResponse({ results: [] });
      }
      return jsonResponse({
        count: 0,
        page: 1,
        page_size: 20,
        next: null,
        previous: null,
        results: [],
        jooble_available: true,
      });
    });

    renderVacancySearch();
    expect(await screen.findByText(/Use Search external vacancies to explore external opportunities\./)).toBeInTheDocument();
    const panel = screen.getByRole("region", { name: "Discover more opportunities" });
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent("Find additional internships and junior IT vacancies through Jooble.");
    const externalSearch = screen.getByRole("button", { name: "Search external vacancies" });
    expect(externalSearch.className).toContain("btn-primary");
    expect(screen.getByRole("status")).toHaveTextContent("InternRadar listings found");
    expect(fetchMock.mock.calls.some(([input]) => String(input).startsWith("/api/vacancies/jooble/"))).toBe(false);

    fireEvent.click(externalSearch);
    expect(await screen.findByText("No matching Jooble vacancies.")).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([input]) => String(input).startsWith("/api/vacancies/jooble/"))).toHaveLength(1);
    fetchMock.mockRestore();
  });
});
