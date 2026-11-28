import next from 'eslint-config-next';

const config = [
  ...next,
  {
    // Pages and layouts are server components: they render once per request, so reading
    // the clock during render is correct there (the purity rule targets client re-renders).
    files: ['app/**/page.tsx', 'app/**/layout.tsx'],
    rules: { 'react-hooks/purity': 'off' },
  },
  { ignores: ['generated/**', '.next/**'] },
];

export default config;
