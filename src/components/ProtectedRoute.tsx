import {Navigate,useLocation} from 'react-router-dom';
import {useStore} from '../store/StoreContext';
import {TOKEN_KEY} from '../lib/api';
export default function ProtectedRoute({children}:{children:React.ReactNode}){const {user}=useStore();const location=useLocation();return user&&sessionStorage.getItem(TOKEN_KEY)?<>{children}</>:<Navigate to="/login" state={{from:location.pathname}} replace/>;}
