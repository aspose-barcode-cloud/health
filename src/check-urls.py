import os
import sys

from url_checker import UrlChecker
from github_job_summary import JobSummary

JOIN_TIMEOUT_SEC = 120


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


def main(urls: list[str]) -> int:
    job_summary = JobSummary(os.environ.get("GITHUB_STEP_SUMMARY", "step_summary.md"))
    job_summary.add_header("Test all menu URLs")

    if not urls:
        no_url_message = "No URLs provided."
        job_summary.add_error(no_url_message)
        print(no_url_message, file=sys.stderr)
        return 1

    url_checker = UrlChecker()
    with url_checker.start() as checker:
        for u in urls:
            url_checker.add_url(u)
        checker.wait(join_timeout_sec=JOIN_TIMEOUT_SEC)
    results = url_checker.results

    # Collect results and write summary
    for res in results:
        if res.ok:
            job_summary.add_success(res.url)
        else:
            job_summary.add_error(f"Broken URL '{res.url}': {res.stderr}")

    job_summary.finalize("Checked {total} failed **{failed}**\nGood={success}")
    if job_summary.has_errors:
        print(job_summary, file=sys.stderr, flush=True)
        return 1
    else:
        print(job_summary, file=sys.stdout, flush=True)
        return 0


if __name__ == "__main__":
    exit(main([url.strip() for url in read_input_lines()]))
