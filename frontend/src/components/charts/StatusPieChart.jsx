import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { useTheme } from '../../contexts/ThemeContext.jsx';
import { OS_STATUS } from '../../utils/constants.js';

const COLORS = ['#2563EB', '#1E56A0', '#8B5CF6', '#10B981', '#EF4444'];

export default function StatusPieChart({ data = [] }) {
  const { isDark } = useTheme();
  const chartData = data.map((item) => ({
    name: OS_STATUS[item.status]?.label || item.status,
    value: Number(item.total),
  }));

  if (!chartData.length) {
    return <div className="flex h-56 items-center justify-center text-sm text-ink-500">Sem OS registradas.</div>;
  }

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={chartData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={3} stroke="none">
            {chartData.map((entry, index) => <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />)}
          </Pie>
          <Tooltip
            contentStyle={{
              borderRadius: 12,
              border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0'}`,
              background: isDark ? '#0B192C' : '#FFFFFF',
              color: isDark ? '#E2E8F0' : '#0F172A',
            }}
            itemStyle={{ color: isDark ? '#E2E8F0' : '#0F172A' }}
          />
          <Legend
            wrapperStyle={{ fontSize: 11 }}
            formatter={(value) => <span style={{ color: isDark ? '#CBD5E1' : '#334155' }}>{value}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
