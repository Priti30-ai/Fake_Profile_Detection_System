import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";

const HEALTH_RESPONSE = {
  success: true,
  model: { ready: true, test_accuracy: 0.9868, samples: 2270 }
};

const PREDICT_RESPONSE = {
  success: true,
  data: {
    username: "lucky_win_9988",
    prediction: "Fake",
    is_fake: true,
    fake_probability: 1,
    confidence: 100,
    risk_level: "High",
    reasons: [
      { type: "risk", text: "Very low posts and follower counts relative to following." },
      { type: "risk", text: "No profile picture, full name or bio details." }
    ],
    saved: true
  }
};

function renderApp() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </MemoryRouter>
  );
}

async function waitForHealth() {
  await waitFor(() => {
    expect(screen.getByText(/98\.7% test accuracy/i)).toBeInTheDocument();
  });
}

function mockApi({ predict = PREDICT_RESPONSE } = {}) {
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.endsWith("/health")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => HEALTH_RESPONSE });
    }
    if (target.endsWith("/predict")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => predict });
    }
    return Promise.reject(new Error(`Unexpected request to ${target}`));
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

test("renders the analyzer form and loads model metadata", async () => {
  mockApi();
  renderApp();

  expect(screen.getByRole("heading", { name: /spot fake profiles/i })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /analyze profile/i })).toBeInTheDocument();
  expect(screen.getByLabelText(/instagram username/i)).toBeInTheDocument();

  await waitForHealth();
});

test("shows validation messages when required fields are empty", async () => {
  mockApi();
  renderApp();
  await waitForHealth();

  fireEvent.click(screen.getByRole("button", { name: /analyze profile/i }));

  expect(screen.getByText(/enter an instagram username/i)).toBeInTheDocument();
  expect(screen.getAllByText(/^required$/i)).toHaveLength(3);
  expect(global.fetch).not.toHaveBeenCalledWith(
    expect.stringContaining("/predict"),
    expect.anything()
  );
});

test("fills the fake example and displays the prediction result", async () => {
  mockApi();
  renderApp();
  await waitForHealth();

  fireEvent.click(screen.getByRole("button", { name: /fake example/i }));
  expect(screen.getByLabelText(/instagram username/i)).toHaveValue("lucky_win_9988");
  expect(screen.getByLabelText(/followers/i)).toHaveValue("42");

  fireEvent.click(screen.getByRole("button", { name: /analyze profile/i }));

  expect(
    await screen.findByRole("heading", { name: /likely fake profile/i })
  ).toBeInTheDocument();
  expect(screen.getByText(/risk level:/i)).toBeInTheDocument();
  expect(screen.getByText(/very low posts/i)).toBeInTheDocument();
});
