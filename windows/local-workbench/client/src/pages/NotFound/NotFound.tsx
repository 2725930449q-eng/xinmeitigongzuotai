import { Link } from 'react-router-dom';

const NotFound = () => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-4">
    <h1 className="text-3xl font-bold">页面不存在</h1>
    <Link className="text-primary underline" to="/dashboard">
      返回工作台
    </Link>
  </div>
);

export default NotFound;
