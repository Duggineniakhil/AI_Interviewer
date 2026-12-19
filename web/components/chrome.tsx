import Link from "next/link";

export function Wordmark() {
  return <Link className="wordmark" href="/" aria-label="Samvad home"><span className="brand-mark" aria-hidden="true"><i/><i/><i/></span>Samvad</Link>;
}

export function Notice({ children }: {children?: React.ReactNode}) {
  return children ? <p className="notice" role="status">{children}</p> : null;
}

export function Status({ value }: {value: string}) {
  return <span className="status" data-status={value}>{value.replaceAll("_", " ")}</span>;
}
