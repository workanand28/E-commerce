// Line icons drawn on a 24px grid, the same style as the storefront's.
// They take the text colour, so style them with text-* classes.
function Icon({ className = 'w-5 h-5', children, strokeWidth = 1.7 }) {
  return (
    <svg viewBox='0 0 24 24' className={className} aria-hidden='true' fill='none' stroke='currentColor' strokeWidth={strokeWidth} strokeLinecap='round' strokeLinejoin='round'>
      {children}
    </svg>
  )
}

export const OrdersIcon = (props) => (
  <Icon {...props}><path d='M4 7.5 12 3.5l8 4v9l-8 4-8-4z' /><path d='m4 7.5 8 4 8-4M12 11.5v9' /></Icon>
)

export const ProductsIcon = (props) => (
  <Icon {...props}><path d='M8.5 4 12 6l3.5-2 4.5 3-2 3.5-1.5-.75V20h-9V9.75L6 10.5 4 7z' /></Icon>
)

export const PlusIcon = (props) => (
  <Icon {...props}><path d='M12 5v14M5 12h14' /></Icon>
)

export const TagIcon = (props) => (
  <Icon {...props}><path d='M3.5 12.1V4.5a1 1 0 0 1 1-1h7.6a1 1 0 0 1 .7.3l7.7 7.7a1 1 0 0 1 0 1.4l-7.6 7.6a1 1 0 0 1-1.4 0l-7.7-7.7a1 1 0 0 1-.3-.7Z' /><circle cx='8' cy='8' r='1.4' /></Icon>
)

export const LogoutIcon = (props) => (
  <Icon {...props}><path d='M14 4.5H6.5v15H14' /><path d='M10.5 12h9M16.5 8.5 20 12l-3.5 3.5' /></Icon>
)

export const BellIcon = (props) => (
  <Icon {...props}><path d='M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9' /><path d='M10 21h4' /></Icon>
)

export const SearchIcon = (props) => (
  <Icon {...props}><circle cx='11' cy='11' r='6.5' /><path d='m16 16 4.5 4.5' /></Icon>
)

export const PencilIcon = (props) => (
  <Icon {...props}><path d='m15.5 5 3.5 3.5L8.5 19H5v-3.5z' /><path d='m13.5 7 3.5 3.5' /></Icon>
)

export const TrashIcon = (props) => (
  <Icon {...props}><path d='M4.5 6.75h15M9.75 6.75V4.5h4.5v2.25M6.75 6.75l.75 12.75h9l.75-12.75' /></Icon>
)

export const ImageIcon = (props) => (
  <Icon {...props}><rect x='3.5' y='4.5' width='17' height='15' rx='2.5' /><circle cx='9' cy='10' r='1.75' /><path d='m4 17 5-4.5 3.5 3 3-2.5L20 17' /></Icon>
)

export const ArrowLeftIcon = (props) => (
  <Icon {...props}><path d='M19.5 12h-15M10.5 6l-6 6 6 6' /></Icon>
)

export const CloseIcon = (props) => (
  <Icon {...props}><path d='m6 6 12 12M18 6 6 18' /></Icon>
)

export const DashboardIcon = (props) => (
  <Icon {...props}><rect x='3.5' y='3.5' width='7' height='9' rx='1.5' /><rect x='13.5' y='3.5' width='7' height='5' rx='1.5' /><rect x='13.5' y='11.5' width='7' height='9' rx='1.5' /><rect x='3.5' y='15.5' width='7' height='5' rx='1.5' /></Icon>
)

export const ReturnIcon = (props) => (
  <Icon {...props}><path d='M9 14 4.5 9.5 9 5' /><path d='M4.5 9.5h10a5 5 0 0 1 0 10H11' /></Icon>
)

export const StarIcon = (props) => (
  <Icon {...props}><path d='m12 3.75 2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.77l-5.1 2.68.97-5.68-4.12-4.02 5.7-.83z' /></Icon>
)

export const ArrowUpIcon = (props) => (
  <Icon {...props} strokeWidth={2}><path d='M12 19V5M6 11l6-6 6 6' /></Icon>
)

export const ArrowDownIcon = (props) => (
  <Icon {...props} strokeWidth={2}><path d='M12 5v14M6 13l6 6 6-6' /></Icon>
)

export const ArrowRightIcon = (props) => (
  <Icon {...props}><path d='M4.5 12h15M13.5 6l6 6-6 6' /></Icon>
)

export const EyeOffIcon = (props) => (
  <Icon {...props}><path d='M3.5 3.5l17 17' /><path d='M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 8.5 6 8.5 6a15.6 15.6 0 0 1-2.6 3.3M14.1 14.2A3 3 0 0 1 9.8 9.9' /><path d='M6.6 7.7C4.6 9.2 3.5 12 3.5 12s3.5 6 8.5 6a8.4 8.4 0 0 0 3.6-.8' /></Icon>
)

export const ReplyIcon = (props) => (
  <Icon {...props}><path d='M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z' /></Icon>
)

export const MailIcon = (props) => (
  <Icon {...props}><rect x='3.5' y='5.5' width='17' height='13' rx='2' /><path d='m4 7 8 6 8-6' /></Icon>
)

// The store's name, set like the storefront header
export function Wordmark({ className = '' }) {
  return (
    <span className={`font-display text-2xl tracking-tight text-ink ${className}`}>
      Z<span className='text-accent'>·</span>Collections
    </span>
  )
}
