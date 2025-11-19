import React, { useState, useMemo, useCallback } from "react";
import {
  Zap,
  Clock,
  Plus,
  Minus,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  GitCommit,
  Calendar,
  Code,
} from "lucide-react";

// --- 1. Type Definitions (TypeScript Interfaces - converted to JSDoc for React JS) ---

/**
 * @typedef {Object} Commit
 * @property {string} sha
 * @property {string} message
 * @property {{additions: number, deletions: number, total: number}} stats
 * @property {string} html_url
 * @property {string} timestamp
 */

/**
 * @typedef {Object} ProductivitySummary
 * @property {number} totalCommits
 * @property {number} totalAdditions
 * @property {number} totalDeletions
 * @property {number} netChange
 * @property {Commit[]} commits
 */

/**
 * @typedef {Object} Inputs
 * @property {string} repoUrl
 * @property {string} engineerName
 * @property {string} targetDate - YYYY-MM-DD
 */

// --- 2. Mock Git Data Function (Using Exponential Backoff for stability) ---

const MAX_RETRIES = 3;
const BASE_DELAY = 1000;

/**
 * Executes a fetch request with exponential backoff.
 * @param {string} url
 * @param {RequestInit} options
 * @param {number} attempt
 * @returns {Promise<Response>}
 */
const fetchWithRetry = async (url, options = {}, attempt = 0) => {
  try {
    const response = await fetch(url, options);
    // Handle rate limiting (403 or 429) explicitly if possible, or just fail for non-2xx
    if (response.status === 403 || response.status === 429) {
      throw new Error(
        `Rate limit hit or Forbidden (Status: ${response.status})`
      );
    }
    if (!response.ok) {
      throw new Error(
        `HTTP Error: ${response.status} - ${response.statusText}`
      );
    }
    return response;
  } catch (error) {
    if (attempt < MAX_RETRIES) {
      const delay = BASE_DELAY * Math.pow(2, attempt) + Math.random() * 500;
      console.warn(
        `Fetch attempt ${
          attempt + 1
        } failed for ${url}. Retrying in ${delay.toFixed(0)}ms...`,
        error.message
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
      return fetchWithRetry(url, options, attempt + 1);
    }
    throw error;
  }
};

/**
 * Fetch commits from GitHub for the given repo, author and date.
 * (Logic retained from the original code, but wrapped in fetchWithRetry)
 * @param {Inputs} inputs
 * @returns {Promise<Commit[]>}
 */
const fetchCommitsFromGit = async (inputs) => {
  console.log(
    `Fetching GitHub commits for ${inputs.engineerName} on ${inputs.targetDate}`
  );

  const match = inputs.repoUrl.match(
    /github\.com[:/]+([^/]+)\/([^/]+)(?:\.git)?/i
  );
  if (!match) {
    throw new Error(
      "Invalid GitHub repository URL. Expected format: https://github.com/owner/repo"
    );
  }
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, "");

  const since = `${inputs.targetDate}T00:00:00Z`;
  const until = `${inputs.targetDate}T23:59:59Z`;

  // Note: Since this is running in an external environment without Vite setup,
  // we cannot rely on import.meta.env.VITE_GITHUB_TOKEN. The token will be ""
  // unless manually inserted by the user outside this component.
  const token = (import.meta as any).env?.VITE_GITHUB_TOKEN || "";

  const headers = {
    Accept: "application/vnd.github.v3+json",
  };
  if (token) headers["Authorization"] = `token ${token}`;

  const perPage = 100;
  let page = 1;
  const allSummaries = [];

  // Paginate through the commits list endpoint
  while (true) {
    const url = `https://api.github.com/repos/${owner}/${repo}/commits?author=${encodeURIComponent(
      inputs.engineerName
    )}&since=${encodeURIComponent(since)}&until=${encodeURIComponent(
      until
    )}&per_page=${perPage}&page=${page}`;

    try {
      const res = await fetchWithRetry(url, { headers });
      const data = await res.json();
      if (!Array.isArray(data)) break;

      allSummaries.push(...data);
      if (data.length < perPage) break;
      page += 1;
    } catch (e) {
      console.error("Error during commit list pagination:", e);
      throw new Error("Error loading the commit list.");
    }
  }

  // For each commit summary, request the full commit to get stats
  const detailedPromises = allSummaries.map(async (c) => {
    const sha = c.sha;
    try {
      const detailUrl = `https://api.github.com/repos/${owner}/${repo}/commits/${sha}`;
      const detailRes = await fetchWithRetry(detailUrl, { headers });
      const detail = await detailRes.json();

      const stats = detail.stats || { additions: 0, deletions: 0, total: 0 };

      return {
        sha,
        message: detail.commit?.message || c.commit?.message || "No message",
        stats: {
          additions: stats.additions || 0,
          deletions: stats.deletions || 0,
          total: stats.total || 0,
        },
        html_url:
          detail.html_url ||
          c.html_url ||
          `https://github.com/${owner}/${repo}/commit/${sha}`,
        timestamp:
          detail.commit?.author?.date ||
          c.commit?.author?.date ||
          new Date().toISOString(),
      };
    } catch (err) {
      console.warn(
        `Could not fetch details for commit ${sha}. Using fallback data.`,
        err
      );
      // Fallback: construct partial commit object
      const fallbackStats = { additions: 0, deletions: 0, total: 0 };
      const fallbackTimestamp =
        c.commit?.author?.date || new Date().toISOString();
      const fallbackUrl =
        c.html_url || `https://github.com/${owner}/${repo}/commit/${sha}`;

      return {
        sha,
        message: c.commit?.message || "Commit detail fetch failed.",
        stats: fallbackStats,
        html_url: fallbackUrl,
        timestamp: fallbackTimestamp,
      };
    }
  });

  const detailed = await Promise.all(detailedPromises);

  // Sort by timestamp ascending
  detailed.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  return detailed;
};

// --- 3. Stats Display Component (Replaced with new style) ---

/**
 * @param {StatsCardProps} props
 * @param {string} props.title
 * @param {number | string} props.value
 * @param {'blue' | 'green' | 'red' | 'gray'} props.color
 * @param {React.ReactNode} props.icon
 */
const StatsCard = ({ title, value, color, icon }) => {
  let bgColor, textColor, ringColor;
  switch (color) {
    case "blue":
      bgColor = "bg-blue-50";
      textColor = "text-blue-600";
      ringColor = "ring-blue-500/50";
      break;
    case "green":
      bgColor = "bg-green-50";
      textColor = "text-green-600";
      ringColor = "ring-green-500/50";
      break;
    case "red":
      bgColor = "bg-red-50";
      textColor = "text-red-600";
      ringColor = "ring-red-500/50";
      break;
    case "gray":
    default:
      bgColor = "bg-gray-50";
      textColor = "text-gray-600";
      ringColor = "ring-gray-500/50";
      break;
  }

  return (
    <div
      className={`p-4 rounded-xl shadow-lg ring-1 ${ringColor} ${bgColor} flex items-start space-x-3 transition duration-300 hover:shadow-xl`}
    >
      <div
        className={`p-2 rounded-full ${textColor} ${bgColor.replace(
          "-50",
          "-200"
        )} shrink-0`}
      >
        {icon}
      </div>
      <div>
        <p className="text-sm font-medium text-gray-500">{title}</p>
        <p className={`mt-0.5 text-2xl font-bold ${textColor}`}>{value}</p>
      </div>
    </div>
  );
};

// --- 4. Main Component: ProductivityAnalyzer ---

const ProductivityAnalyzer = () => {
  const today = useMemo(() => new Date().toISOString().split("T")[0], []);

  /** @type {[Inputs, React.Dispatch<React.SetStateAction<Inputs>>]} */
  const [inputs, setInputs] = useState<any>({
    repoUrl: "https://github.com/angular/angular",
    engineerName: "mgechev",
    targetDate: "2025-11-15", // Default to a past date with known activity for demonstration
  });

  /** @type {[ProductivitySummary | null, React.Dispatch<React.SetStateAction<ProductivitySummary | null>>]} */
  const [summary, setSummary] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setInputs((prev: any) => ({ ...prev, [e.target.name]: e.target.value }));
  }, []);

  /**
   * Handle productivity analysis.
   * @param {React.FormEvent} e
   */
  const handleAnalyze = useCallback(
    async (e) => {
      e.preventDefault();
      setSummary(null);
      setError(null);
      setIsLoading(true);

      if (!inputs.repoUrl || !inputs.engineerName || !inputs.targetDate) {
        setError("Please fill in all fields.");
        setIsLoading(false);
        return;
      }

      try {
        const commits = await fetchCommitsFromGit(inputs);

        const totalAdditions = commits.reduce(
          (sum, commit) => sum + commit.stats.additions,
          0
        );
        const totalDeletions = commits.reduce(
          (sum, commit) => sum + commit.stats.deletions,
          0
        );

        /** @type {ProductivitySummary} */
        const calculatedSummary = {
          totalCommits: commits.length,
          totalAdditions: totalAdditions,
          totalDeletions: totalDeletions,
          netChange: totalAdditions - totalDeletions,
          commits: commits, // Already sorted in fetchCommitsFromGit
        };

        setSummary(calculatedSummary);
        if (commits.length === 0) {
          setError("No commits found for the specified author on this date.");
        }
      } catch (err: any) {
        setError(
          `Data fetch error: ${
            err?.message || "Unknown"
          }. Please check the repository URL and engineer username. (Note: GitHub API rate limits may apply).`
        );
        console.error("Analysis Error:", err);
      } finally {
        setIsLoading(false);
      }
    },
    [inputs]
  );

  // Utility to format timestamp
  const formatTime = (timestamp: string) => {
    try {
      return new Date(timestamp).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
    } catch (e) {
      return "N/A";
    }
  };

  // --- Render UI ---
  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-8 font-inter">
      <style>{`
        .font-inter {
          font-family: 'Inter', sans-serif;
        }
        /* Custom scrollbar for detailed list */
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background-color: #d1d5db; /* gray-300 */
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background-color: #f3f4f6; /* gray-100 */
        }
      `}</style>
      <div className="max-w-5xl mx-auto">
        <header className="text-center mb-8">
          <h1 className="text-4xl font-extrabold text-gray-800 mb-2 flex items-center justify-center">
            <Zap className="h-8 w-8 text-blue-500 mr-3" />
            Git Productivity Dashboard
          </h1>
          <p className="text-gray-500">
            Quickly analyze an engineer's commit activity for a specific day on
            GitHub.
          </p>
          <hr className="mt-4 border-blue-200" />
        </header>

        {/* Input Area */}
        <div className="bg-white p-6 rounded-2xl shadow-2xl mb-8 border border-blue-100">
          <h2 className="text-xl font-semibold text-blue-600 mb-4 flex items-center">
            <Code className="h-5 w-5 mr-2" />
            Query Parameters
          </h2>
          <form onSubmit={handleAnalyze} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="repoUrl"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Repository URL
                </label>
                <input
                  type="url"
                  id="repoUrl"
                  name="repoUrl"
                  value={inputs.repoUrl}
                  onChange={handleChange}
                  placeholder="https://github.com/owner/repo"
                  className="block w-full rounded-xl border-gray-300 shadow-inner focus:border-blue-500 focus:ring-blue-500 p-3 border"
                  required
                />
                <p className="text-xs text-gray-400 mt-1">
                  Example: `https://github.com/angular/angular`
                </p>
              </div>
              <div>
                <label
                  htmlFor="engineerName"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Engineer Name (GitHub Username)
                </label>
                <input
                  type="text"
                  id="engineerName"
                  name="engineerName"
                  value={inputs.engineerName}
                  onChange={handleChange}
                  placeholder="github_username"
                  className="block w-full rounded-xl border-gray-300 shadow-inner focus:border-blue-500 focus:ring-blue-500 p-3 border"
                  required
                />
                <p className="text-xs text-gray-400 mt-1">
                  Must match the commit author username.
                </p>
              </div>
              <div>
                <label
                  htmlFor="targetDate"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Analysis Date
                </label>
                <input
                  type="date"
                  id="targetDate"
                  name="targetDate"
                  value={inputs.targetDate}
                  onChange={handleChange}
                  max={today}
                  className="block w-full rounded-xl border-gray-300 shadow-inner focus:border-blue-500 focus:ring-blue-500 p-3 border"
                  required
                />
                <p className="text-xs text-gray-400 mt-1">
                  Select a date to analyze.
                </p>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 px-4 bg-blue-600 text-white font-bold rounded-xl shadow-lg hover:bg-blue-700 transition duration-150 disabled:bg-gray-400 disabled:cursor-not-allowed flex items-center justify-center space-x-2 transform active:scale-[0.98]"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <RefreshCw className="animate-spin h-5 w-5" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <span>Analyze Git Productivity</span>
              )}
            </button>
          </form>
        </div>

        {/* Error/Info Message Area */}
        {error && (
          <div className="p-4 mb-8 bg-yellow-50 border border-yellow-400 text-yellow-800 rounded-xl flex items-center space-x-3 shadow-md">
            <AlertTriangle className="h-5 w-5 text-yellow-600 shrink-0" />
            <span className="font-medium text-sm">{error}</span>
          </div>
        )}

        {/* Results Area */}
        {summary && (
          <div className="bg-white p-6 rounded-2xl shadow-2xl border border-green-100">
            <h2 className="text-2xl font-bold text-green-700 mb-6 flex items-center border-b pb-3">
              <Calendar className="h-6 w-6 mr-2" />
              Analysis Results ({inputs.targetDate})
            </h2>

            {/* Metrics Summary Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-8">
              <StatsCard
                title="Total Commits"
                value={summary.totalCommits}
                color="blue"
                icon={<GitCommit className="h-5 w-5" />}
              />
              <StatsCard
                title="Lines Added (+)"
                value={summary.totalAdditions.toLocaleString()}
                color="green"
                icon={<Plus className="h-5 w-5" />}
              />
              <StatsCard
                title="Lines Deleted (-)"
                value={summary.totalDeletions.toLocaleString()}
                color="red"
                icon={<Minus className="h-5 w-5" />}
              />
              <StatsCard
                title="Net Change"
                value={summary.netChange.toLocaleString()}
                color={summary.netChange >= 0 ? "green" : "red"}
                icon={<Clock className="h-5 w-5" />}
              />
            </div>

            {/* Detailed Commits List */}
            <h3 className="text-lg font-semibold text-gray-700 mb-4 border-b pb-2">
              Detailed Commit List ({summary.commits.length})
            </h3>
            <div className="space-y-4 max-h-[500px] overflow-y-auto pr-3 custom-scrollbar">
              {summary.commits.map((commit: any, index: number) => (
                <div
                  key={commit.sha}
                  className="p-4 bg-gray-50 rounded-xl border border-gray-200 hover:shadow-md transition grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                >
                  <div className="md:col-span-8">
                    <p className="font-medium text-gray-800 leading-snug">
                      <span className="text-xs text-gray-400 mr-2 font-normal">
                        {index + 1}.
                      </span>
                      {commit.message}
                    </p>
                    <div className="text-xs text-gray-500 mt-1 flex flex-wrap items-center space-x-4">
                      <span className="font-mono text-gray-400 hidden sm:inline">
                        {commit.sha.substring(0, 7)}
                      </span>
                      <span className="flex items-center space-x-1">
                        <Clock className="h-3 w-3" />
                        <span>{formatTime(commit.timestamp)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="md:col-span-4 flex justify-between items-center md:justify-end space-x-4">
                    <p className="flex-shrink-0">
                      <span className="text-green-600 font-bold mr-1">
                        +{commit.stats.additions.toLocaleString()}
                      </span>
                      <span className="text-red-600 font-bold mr-3">
                        -{commit.stats.deletions.toLocaleString()}
                      </span>
                      <span className="text-gray-400 hidden lg:inline">
                        ({commit.stats.total.toLocaleString()})
                      </span>
                    </p>
                    <a
                      href={commit.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-500 hover:text-blue-700 font-medium text-sm flex items-center space-x-1 flex-shrink-0"
                    >
                      <span className="hidden sm:inline">View Commit</span>
                      <ArrowRight className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ProductivityAnalyzer;
