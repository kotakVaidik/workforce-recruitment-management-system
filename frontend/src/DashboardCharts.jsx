import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'

const colors = ['#2563eb', '#39a0ed', '#16a34a', '#d97706', '#94a3b8']

export function ApplicationChart({ data }) {
  if (!data.length) return <EmptyChart label="No application data yet" />
  return <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 10, right: 12, left: -18, bottom: 4 }}>
    <CartesianGrid stroke="#eef2f6" vertical={false} />
    <XAxis dataKey="name" tick={{ fill: '#718096', fontSize: 11 }} axisLine={false} tickLine={false} />
    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
    <Tooltip cursor={{ fill: '#f5f8fc' }} contentStyle={{ border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 6px 20px #142b4a12' }} />
    <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={44} />
  </BarChart></ResponsiveContainer></div>
}

export function AttendanceChart({ data }) {
  if (!data.length) return <EmptyChart label="No attendance data yet" />
  return <>
    <div className="donut-wrap">
      <ResponsiveContainer width="100%" height="100%"><PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={78} paddingAngle={3} stroke="none">
          {data.map((item, index) => <Cell key={item.name} fill={colors[index % colors.length]} />)}
        </Pie>
        <Tooltip contentStyle={{ border: '1px solid #e2e8f0', borderRadius: 8 }} />
      </PieChart></ResponsiveContainer>
      <div className="donut-center"><b>{data.reduce((sum, item) => sum + item.value, 0)}</b><small>records</small></div>
    </div>
    <div className="chart-legend">{data.map((item, index) => <div key={item.name}><span style={{ background: colors[index % colors.length] }} />{item.name}<b>{item.value}</b></div>)}</div>
  </>
}

function EmptyChart({ label }) {
  return <div className="empty-chart"><span>{label}</span></div>
}
