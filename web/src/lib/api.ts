const API = process.env.NEXT_PUBLIC_API_URL!;
export async function api(path:string, options:RequestInit={}) {
  const res = await fetch(`${API}${path}`, { ...options, headers:{'Content-Type':'application/json', ...(options.headers||{})}, cache:'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
