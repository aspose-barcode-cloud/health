import os
import sys

from url_checker import UrlChecker
from github_job_summary import JobSummary

JOIN_TIMEOUT_SEC = 120


JOB_SUMMARY = JobSummary(os.environ.get("GITHUB_STEP_SUMMARY", "step_summary.md"))
JOB_SUMMARY.add_header("Test all URLs")


def read_input_lines():
    """
    Read lines from stdin, stripping newlines.
    If stdin is empty (not piped), return sys.argv[1:]
    """
    if sys.stdin.isatty():
        # stdin is a terminal, use fallback or empty list
        return sys.argv[1:]
    else:
        # stdin is piped or redirected
        return [line.strip() for line in sys.stdin if line.strip()]


def main(urls):
    url_checker = UrlChecker()
    with url_checker.start() as checker:
        for u in urls:
            url_checker.add_url(u)
        checker.wait(join_timeout_sec=JOIN_TIMEOUT_SEC)
    results = url_checker.results

    # Collect results and write summary
    for res in results:
        if res.ok:
            JOB_SUMMARY.add_success(res.url)
        else:
            JOB_SUMMARY.add_error(f"Broken URL '{res.url}': {res.stderr}")

    JOB_SUMMARY.finalize("Checked {total} failed **{failed}**\nGood={success}")
    if JOB_SUMMARY.has_errors:
        print(JOB_SUMMARY, file=sys.stderr, flush=True)
        return 1
    else:
        print(JOB_SUMMARY, file=sys.stdout, flush=True)
        return 0


if __name__ == "__main__":
    exit(main([url.strip() for url in read_input_lines()]))
