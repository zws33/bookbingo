import {
  Book,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  Ellipsis,
  Info,
  LayoutGrid,
  Library,
  List,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trophy,
  Users,
  X,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';
import { cn } from '../../lib/cn.js';

// Lucide's default stroke of 2 reads heavy beside the Noto Serif headings, so
// every icon in the app goes through here to share one stroke and size.
function withDefaults(Lucide: LucideIcon, sizeClass = 'w-5 h-5') {
  function Icon({ className, ...props }: LucideProps) {
    return (
      <Lucide
        strokeWidth={1.75}
        className={cn(sizeClass, 'shrink-0', className)}
        {...props}
      />
    );
  }
  Icon.displayName = Lucide.displayName;
  return Icon;
}

export const BookIcon = withDefaults(Book);
export const BookOpenIcon = withDefaults(BookOpen);
export const CheckIcon = withDefaults(Check, 'w-4 h-4');
export const ChevronIcon = withDefaults(ChevronDown, 'w-4 h-4');
export const ChevronLeftIcon = withDefaults(ChevronLeft);
export const CloseIcon = withDefaults(X);
export const GridIcon = withDefaults(LayoutGrid);
export const InfoIcon = withDefaults(Info, 'w-4 h-4');
export const LibraryIcon = withDefaults(Library);
export const ListIcon = withDefaults(List);
export const MoreIcon = withDefaults(Ellipsis);
export const PlusIcon = withDefaults(Plus);
export const SearchIcon = withDefaults(Search);
export const SettingsIcon = withDefaults(Settings);
export const SidebarIcon = withDefaults(PanelLeft);
export const SparklesIcon = withDefaults(Sparkles);
export const TrophyIcon = withDefaults(Trophy);
export const UsersIcon = withDefaults(Users);
