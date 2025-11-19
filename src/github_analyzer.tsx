import React, { useState, useMemo } from "react";

// --- 1. Type Definitions (TypeScript Interfaces) ---

interface Commit {
  sha: string;
  message: string;
  stats: {
    additions: number;
    deletions: number;
    total: number;
  };
  html_url: string;
  timestamp: string;
}

interface ProductivitySummary {
  totalCommits: number;
  totalAdditions: number;
  totalDeletions: number;
  netChange: number;
  commits: Commit[];
}

interface Inputs {
  repoUrl: string;
  engineerName: string;
  targetDate: string; // YYYY-MM-DD
}

// --- 2. Mock Git Data Function ---
/**
 * Fetch commits from GitHub for the given repo, author and date.
 * - Parses `inputs.repoUrl` to extract owner/repo
 * - Uses `author`, `since`, `until` query params to restrict to the date
 * - Handles pagination and fetches per-commit details (to obtain stats)
 *
 * If you want to authenticate (recommended for higher rate limits or private
 * repos), set `VITE_GITHUB_TOKEN` in your environment (Vite style). The
 * function will use `import.meta.env.VITE_GITHUB_TOKEN` when present.
 */
const fetchCommitsFromGit = async (inputs: Inputs): Promise<Commit[]> => {
  console.log(
    `Fetching GitHub commits for ${inputs.engineerName} on ${inputs.targetDate}`
  );

  // Parse owner/repo from common GitHub URL formats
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

  const token = (import.meta as any).env?.VITE_GITHUB_TOKEN || "";
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
  };
  if (token) headers["Authorization"] = `token ${token}`;

  const perPage = 100;
  let page = 1;
  const allSummaries: any[] = [];

  // Paginate through the commits list endpoint
  while (true) {
    const url = `https://api.github.com/repos/${owner}/${repo}/commits?author=${encodeURIComponent(
      inputs.engineerName
    )}&since=${encodeURIComponent(since)}&until=${encodeURIComponent(
      until
    )}&per_page=${perPage}&page=${page}`;

    const res = await fetch(url, { headers });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`GitHub API error ${res.status}: ${body}`);
    }
    const data = await res.json();
    if (!Array.isArray(data)) break;

    allSummaries.push(...data);
    if (data.length < perPage) break;
    page += 1;
  }

  // For each commit summary, request the full commit to get stats
  const detailed = await Promise.all(
    allSummaries.map(async (c: any) => {
      const sha = c.sha;
      try {
        const detailRes = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/commits/${sha}`,
          { headers }
        );
        if (!detailRes.ok) {
          // Fallback: construct partial commit object even if detail fetch fails
          return {
            sha,
            message: c.commit?.message || "",
            stats: { additions: 0, deletions: 0, total: 0 },
            html_url:
              c.html_url || `https://github.com/${owner}/${repo}/commit/${sha}`,
            timestamp: c.commit?.author?.date || "",
          } as Commit;
        }
        const detail = await detailRes.json();
        return {
          sha,
          message: detail.commit?.message || c.commit?.message || "",
          stats: {
            additions: (detail.stats && detail.stats.additions) || 0,
            deletions: (detail.stats && detail.stats.deletions) || 0,
            total: (detail.stats && detail.stats.total) || 0,
          },
          html_url:
            detail.html_url ||
            c.html_url ||
            `https://github.com/${owner}/${repo}/commit/${sha}`,
          timestamp:
            detail.commit?.author?.date || c.commit?.author?.date || "",
        } as Commit;
      } catch (err) {
        // On any per-commit error, return a minimal representation
        return {
          sha,
          message: c.commit?.message || "",
          stats: { additions: 0, deletions: 0, total: 0 },
          html_url:
            c.html_url || `https://github.com/${owner}/${repo}/commit/${sha}`,
          timestamp: c.commit?.author?.date || "",
        } as Commit;
      }
    })
  );

  // Sort by timestamp ascending to retain previous behavior
  detailed.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  return detailed;
};

// --- 3. Stats Display Component ---

interface StatsCardProps {
  title: string;
  value: number | string;
  color: "blue" | "green" | "red" | "gray";
}

const StatsCard: React.FC<StatsCardProps> = ({ title, value, color }) => {
  let bgColor, textColor;
  switch (color) {
    case "blue":
      bgColor = "bg-blue-100";
      textColor = "text-blue-700";
      break;
    case "green":
      bgColor = "bg-green-100";
      textColor = "text-green-700";
      break;
    case "red":
      bgColor = "bg-red-100";
      textColor = "text-red-700";
      break;
    case "gray":
    default:
      bgColor = "bg-gray-100";
      textColor = "text-gray-700";
      break;
  }

  return (
    <div
      className={`p-5 rounded-xl shadow-lg ${bgColor} transform hover:scale-[1.02] transition duration-300`}
    >
      <p className="text-sm font-medium text-gray-500">{title}</p>
      <p className={`mt-1 text-3xl font-bold ${textColor}`}>{value}</p>
    </div>
  );
};

// --- 4. Main Component: ProductivityAnalyzer ---

const ProductivityAnalyzer: React.FC = () => {
  const today = useMemo(() => new Date().toISOString().split("T")[0], []);

  const [inputs, setInputs] = useState<Inputs>({
    repoUrl: "https://github.com/my-org/my-repo",
    engineerName: "john_doe",
    targetDate: today,
  });

  const [summary, setSummary] = useState<ProductivitySummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputs({ ...inputs, [e.target.name]: e.target.value });
  };

  /**
   * Handle productivity analysis.
   */
  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setSummary(null);
    setError(null);
    setIsLoading(true);

    // Kiểm tra đầu vào cơ bản
    if (!inputs.repoUrl || !inputs.engineerName || !inputs.targetDate) {
      setError("Vui lòng điền đầy đủ thông tin vào tất cả các trường.");
      setIsLoading(false);
      return;
    }

    try {
      const commits = await fetchCommitsFromGit(inputs);

      // Logic Tính toán Năng suất
      const totalAdditions = commits.reduce(
        (sum, commit) => sum + commit.stats.additions,
        0
      );
      const totalDeletions = commits.reduce(
        (sum, commit) => sum + commit.stats.deletions,
        0
      );

      const calculatedSummary: ProductivitySummary = {
        totalCommits: commits.length,
        totalAdditions: totalAdditions,
        totalDeletions: totalDeletions,
        netChange: totalAdditions - totalDeletions,
        commits: commits.sort(
          (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        ),
      };

      setSummary(calculatedSummary);
    } catch (err) {
      setError("Lỗi mô phỏng truy xuất dữ liệu. Vui lòng thử lại.");
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  // --- Render UI ---
  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-8 font-sans">
      <div className="max-w-4xl mx-auto">
        <header className="text-center mb-8">
          <h1 className="text-4xl font-extrabold text-gray-800 mb-2">
            Git Productivity Analyzer
          </h1>
          <p className="text-gray-500">
            Quick demo: fetch and analyze an engineer's commits for a single
            day.
          </p>
          <hr className="mt-4 border-blue-200" />
        </header>

        {/* Khu vực Nhập liệu */}
        <div className="bg-white p-6 rounded-2xl shadow-xl mb-8">
          <h2 className="text-xl font-semibold text-blue-600 mb-4">
            Query Parameters
          </h2>
          <form onSubmit={handleAnalyze} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="repoUrl"
                  className="block text-sm font-medium text-gray-700"
                >
                  Repository URL (Simulated)
                </label>
                <input
                  type="url"
                  id="repoUrl"
                  name="repoUrl"
                  value={inputs.repoUrl}
                  onChange={handleChange}
                  placeholder="https://github.com/..."
                  className="mt-1 block w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 p-2 border"
                  required
                />
              </div>
              <div>
                <label
                  htmlFor="engineerName"
                  className="block text-sm font-medium text-gray-700"
                >
                  Engineer Name (Simulated)
                </label>
                <input
                  type="text"
                  id="engineerName"
                  name="engineerName"
                  value={inputs.engineerName}
                  onChange={handleChange}
                  placeholder="john_doe"
                  className="mt-1 block w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 p-2 border"
                  required
                />
              </div>
              <div>
                <label
                  htmlFor="targetDate"
                  className="block text-sm font-medium text-gray-700"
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
                  className="mt-1 block w-full rounded-lg border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 p-2 border"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-100 border border-red-400 text-red-700 rounded-lg">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3 px-4 bg-blue-600 text-white font-bold rounded-lg shadow-md hover:bg-blue-700 transition duration-150 disabled:bg-gray-400 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
              disabled={isLoading}
            >
              {isLoading ? (
                <svg
                  className="animate-spin h-5 w-5 text-white"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
              ) : (
                <span>Analyze Productivity</span>
              )}
            </button>
          </form>
        </div>

        {/* Results Area */}
        {summary && (
          <div className="bg-white p-6 rounded-2xl shadow-xl">
            <h2 className="text-2xl font-bold text-green-600 mb-4">
              Analysis Results ({inputs.targetDate})
            </h2>

            {/* Bảng Tóm tắt Số liệu */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
              <StatsCard
                title="Total Commits"
                value={summary.totalCommits}
                color="blue"
              />
              <StatsCard
                title="Lines Added (+)"
                value={summary.totalAdditions.toLocaleString()}
                color="green"
              />
              <StatsCard
                title="Lines Deleted (-)"
                value={summary.totalDeletions.toLocaleString()}
                color="red"
              />
              <StatsCard
                title="Net Change"
                value={summary.netChange.toLocaleString()}
                color={summary.netChange >= 0 ? "green" : "red"}
              />
            </div>

            {/* Detailed Commits List */}
            <h3 className="text-lg font-semibold text-gray-700 mb-3 border-b pb-2">
              Detailed Commits List
            </h3>
            <div className="space-y-3 max-h-96 overflow-y-auto pr-2">
              {summary.commits.map((commit) => (
                <div
                  key={commit.sha}
                  className="p-3 bg-gray-50 rounded-lg border border-gray-200 hover:shadow-md transition"
                >
                  <p className="font-medium text-gray-800 leading-snug">
                    {commit.message}
                  </p>
                  <div className="text-xs text-gray-500 mt-1 flex justify-between items-center">
                    <p>
                      <span className="text-green-600 font-bold mr-2">
                        +{commit.stats.additions}
                      </span>
                      <span className="text-red-600 font-bold mr-4">
                        -{commit.stats.deletions}
                      </span>
                      <span className="text-gray-400">
                        ({commit.stats.total} lines)
                      </span>
                    </p>
                    <a
                      href={commit.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-500 hover:text-blue-700 font-medium"
                    >
                      View commit →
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
