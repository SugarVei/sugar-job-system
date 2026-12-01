export default function CompanyMonogram({ name }: { name: string }) {
  return <span className="jobs-monogram" aria-hidden="true">{Array.from(name.trim())[0] || '·'}</span>;
}
