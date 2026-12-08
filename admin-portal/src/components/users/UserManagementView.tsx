'use client';

import React, { useState, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useBlogStore } from '../../store/useBlogStore';
import { useShallow } from 'zustand/react/shallow';
import { useQueryState } from '../../hooks/useQueryState';
import { UserAccount, UserRole, Website } from '../../types';
import { getAllowedInviteRoles, canManageUsers, isGlobalScopeRole, cleanAvatarUrl, canAccessModule, getDefaultRoleModules, AppModule } from '../../utils/permissions';
import { DeleteConfirmModal } from '../common/DeleteConfirmModal';
import { 
  Users, 
  ShieldCheck, 
  UserPlus, 
  Search, 
  CheckCircle2, 
  XCircle, 
  Check, 
  X, 
  Globe, 
  Plus,
  Mail, 
  Trash2, 
  Edit3, 
  KeyRound,
  Shield,
  Crown,
  Network,
  ChevronRight,
  Building2,
  ArrowUpRight,
  Briefcase,
  Share2,
  MessageSquare,
  Copy,
  RefreshCw,
  Eye,
  EyeOff,
  Send,
  Boxes,
  FileText,
  Kanban,
  Image as ImageIcon,
  Tags,
  ArrowRightLeft,
  BarChart3,
  Settings,
  Lock,
  Unlock,
  RotateCcw
} from 'lucide-react';

export const PLUGIN_MODULES: {
  id: AppModule;
  name: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'blogs', name: 'Blog Studio', desc: 'Writing, editing & translations', icon: FileText },
  { id: 'workflow', name: 'Workflow Board', desc: 'Review & approval pipeline', icon: Kanban },
  { id: 'media', name: 'Media Library', desc: 'Uploads & WebP compression', icon: ImageIcon },
  { id: 'taxonomy', name: 'Categories & Tags', desc: 'Categories & hashtag tagging', icon: Tags },
  { id: 'redirects', name: 'Link Redirects', desc: 'Permanent URL migration rules', icon: ArrowRightLeft },
  { id: 'analytics', name: 'Analytics Hub', desc: 'Traffic & author performance', icon: BarChart3 },
  { id: 'users', name: 'Team Roles & Permissions', desc: 'User management & permissions', icon: Users },
  { id: 'settings', name: 'Website Settings', desc: 'API keys, webhooks & site settings', icon: Settings },
];

export const DELEGATABLE_ROLES: { role: UserRole; label: string; desc: string }[] = [
  { role: 'Editor', label: 'Editor', desc: 'Reviews drafts, requests revisions & approves' },
  { role: 'Content Writer', label: 'Content Writer', desc: 'Authors drafts and submits for review' },
  { role: 'SEO Manager', label: 'SEO Manager', desc: 'Configures metadata, canonicals and tags' },
  { role: 'Publisher', label: 'Publisher', desc: 'Releases approved blogs live to CDN' },
];

const ALL_ROLES: UserRole[] = [
  'Super Admin',
  'Website Admin',
  'Role Admin',
  'Editor',
  'Content Writer',
  'Publisher',
  'SEO Manager',
  'Developer',
];

interface RBACPermission {
  id: string;
  label: string;
  description: string;
  allowedRoles: UserRole[];
}

const PERMISSIONS_MATRIX: RBACPermission[] = [
  {
    id: 'blog.create',
    label: 'Create Draft Blogs',
    description: 'Can initiate new blog drafts in editor',
    allowedRoles: ['Super Admin', 'Website Admin', 'Role Admin', 'Editor', 'Content Writer'],
  },
  {
    id: 'blog.edit_own',
    label: 'Edit Own Drafts',
    description: 'Can edit content authored by self',
    allowedRoles: ['Super Admin', 'Website Admin', 'Role Admin', 'Editor', 'Content Writer'],
  },
  {
    id: 'blog.edit_assigned',
    label: 'Edit Any Blog',
    description: 'Can edit blogs written by any author across the website',
    allowedRoles: ['Super Admin', 'Website Admin', 'Role Admin', 'Editor'],
  },
  {
    id: 'blog.review_approve',
    label: 'Review & Approve Posts',
    description: 'Can accept/reject drafts in the review workflow',
    allowedRoles: ['Super Admin', 'Website Admin', 'Role Admin', 'Editor'],
  },
  {
    id: 'blog.publish_schedule',
    label: 'Publish & Schedule Posts',
    description: 'Can publish posts live and refresh connected websites',
    allowedRoles: ['Super Admin', 'Website Admin', 'Publisher'],
  },
  {
    id: 'seo.edit',
    label: 'Edit SEO & Social Studio',
    description: 'Can edit meta tags, canonicals, robots & Open Graph',
    allowedRoles: ['Super Admin', 'Website Admin', 'Editor', 'SEO Manager'],
  },
  {
    id: 'site.manage',
    label: 'Old Link Redirects, Categories & Tags',
    description: 'Can add URL redirects, categories, and tags',
    allowedRoles: ['Super Admin', 'Website Admin', 'Publisher', 'SEO Manager'],
  },
  {
    id: 'users.manage',
    label: 'Team Roles & Permissions',
    description: 'Can invite users, modify roles, and change website settings',
    allowedRoles: ['Super Admin', 'Website Admin', 'Role Admin'],
  },
];

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const specials = '!@#$%&*';
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const spec = specials.charAt(Math.floor(Math.random() * specials.length));
  const num = Math.floor(1000 + Math.random() * 9000);
  return `Jupsoft@${num}${spec}${rand}`;
}

const UserAvatarImg: React.FC<{ src: string; name?: string; sizeClasses: string }> = ({ src, name, sizeClasses }) => {
  const [hasError, setHasError] = useState(false);
  const initial = (name?.trim()?.charAt(0) || 'U').toUpperCase();

  if (hasError) {
    return (
      <div
        className={`${sizeClasses} rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold border border-indigo-200 dark:border-indigo-800 shrink-0 select-none`}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name || 'User avatar'}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`${sizeClasses} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0`}
    />
  );
};

function renderUserAvatar(avatar?: string | null, name?: string, sizeClasses = 'w-8 h-8 text-xs') {
  const safeAvatar = cleanAvatarUrl(avatar);
  if (safeAvatar && safeAvatar.trim() !== '') {
    return <UserAvatarImg src={safeAvatar} name={name} sizeClasses={sizeClasses} />;
  }
  const initial = (name?.trim()?.charAt(0) || 'U').toUpperCase();
  return (
    <div
      className={`${sizeClasses} rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold border border-indigo-200 dark:border-indigo-800 shrink-0 select-none`}
    >
      {initial}
    </div>
  );
}

export function isRootSuperAdminAccount(user?: UserAccount | null): boolean {
  if (!user) return false;
  return (
    user.id === 'usr-superadmin' ||
    user.email?.toLowerCase().trim() === 'superadmin@jupsoft.com' ||
    user.name?.toLowerCase().trim().includes('sachin sharma')
  );
}

export function isSuperAdminAccount(user?: UserAccount | null): boolean {
  if (!user) return false;
  return (
    isRootSuperAdminAccount(user) ||
    user.role === 'Super Admin' ||
    user.roles?.includes('Super Admin') ||
    user.roleAssignments?.['all'] === 'Super Admin' ||
    Object.values(user.roleAssignments || {}).includes('Super Admin')
  );
}

export const UserManagementView: React.FC = () => {
  const searchParams = useSearchParams();
  const { setParam } = useQueryState();

  const { 
    users, 
    websites, 
    activeWebsiteId, 
    activeRole,
    currentUser,
    fetchUsers,
    addUser, 
    updateUser, 
    deleteUser, 
    resetUserPassword,
    sendUserCredentials,
    showNotification 
  } = useBlogStore(
    useShallow((s) => ({
      users: s.users,
      websites: s.websites,
      activeWebsiteId: s.activeWebsiteId,
      activeRole: s.activeRole,
      currentUser: s.currentUser,
      fetchUsers: s.fetchUsers,
      addUser: s.addUser,
      updateUser: s.updateUser,
      deleteUser: s.deleteUser,
      resetUserPassword: s.resetUserPassword,
      sendUserCredentials: s.sendUserCredentials,
      showNotification: s.showNotification,
    }))
  );

  const isSuperAdmin = isGlobalScopeRole(activeRole);
  const allowedRoles = getAllowedInviteRoles(activeRole);
  const visibleWebsites = isSuperAdmin
    ? websites
    : websites.filter((w) => currentUser?.roleAssignments?.[w.id]);

  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    userId: string;
    userName: string;
  }>({
    isOpen: false,
    userId: '',
    userName: '',
  });

  React.useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setIsLoadingUsers(true);
    });
    fetchUsers().finally(() => {
      if (active) setIsLoadingUsers(false);
    });
    return () => { active = false; };
  }, [fetchUsers]);

  const handleDeleteUser = (id: string, name: string) => {
    if (deletingUserId) return;
    const target = users.find((u) => u.id === id);
    if (isRootSuperAdminAccount(target) || id === 'usr-superadmin') {
      showNotification('The Root Super Admin master account is permanently protected and cannot be deleted.', 'error');
      return;
    }
    if (currentUser?.id === id) {
      showNotification('You cannot delete your own account.', 'error');
      return;
    }
    if (!isSuperAdmin && isSuperAdminAccount(target)) {
      showNotification('Only Super Admin can delete a Super Admin account.', 'error');
      return;
    }
    setDeleteModalState({
      isOpen: true,
      userId: id,
      userName: name,
    });
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteModalState.userId || deletingUserId) return;
    setDeletingUserId(deleteModalState.userId);
    try {
      await deleteUser(deleteModalState.userId);
      setDeleteModalState({ isOpen: false, userId: '', userName: '' });
      showNotification(`Revoked access for ${deleteModalState.userName}`, 'success');
    } catch (err: unknown) {
      showNotification(err instanceof Error ? err.message : 'Failed to remove user', 'error');
    } finally {
      setDeletingUserId(null);
    }
  };

  const tabParam = (searchParams.get('tab') as 'hierarchy' | 'directory' | 'matrix') || 'directory';
  const [activeTab, setActiveTab] = useState<'hierarchy' | 'directory' | 'matrix'>(tabParam);

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [tenantFilter, setTenantFilter] = useState<string>('all');
  const [isInviteOpen, setIsInviteOpen] = useState(false);

  // Dedicated Website Admin Team Inspection Modal
  const [inspectingWebsite, setInspectingWebsite] = useState<Website | null>(null);

  const getInvitationText = (user: UserAccount, site?: Website, password?: string) => {
    const websiteName = site?.name || 'Jupsoft Cloud & ERP';
    const domain = site?.domain || 'cloud.jupsoft.com';
    const roleName = user.roleAssignments?.[site?.id || ''] || user.roleAssignments?.['all'] || 'Team Member';
    const managedScope = roleName === 'Role Admin' && user.managedRoles && user.managedRoles.length > 0
      ? `\n*Managed Roles Scope:* ${user.managedRoles.join(', ')}`
      : '';
    const portalUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : `https://${domain}/login`;
    const pwd = password || user.tempPassword || 'Provided by Administrator';

    return `*Welcome to Jupsoft CMS!*

Your team account has been configured for *${websiteName}* (${domain}).

*Login Portal:* ${portalUrl}
*User ID / Email:* ${user.email}
*Temporary Password:* ${pwd}
*Role:* ${roleName}${managedScope}

_Please log in and update your password on your first sign-in._`;
  };

  // Invite Form state - Clean unselected state requiring explicit user selection
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteWebsiteId, setInviteWebsiteId] = useState<string>('');
  const [inviteRole, setInviteRole] = useState<UserRole | ''>('');
  const [inviteReportsTo, setInviteReportsTo] = useState<string>('');
  const [inviteReportsToCustom, setInviteReportsToCustom] = useState<string>('');
  const [inviteManagedRoles, setInviteManagedRoles] = useState<UserRole[]>(['Editor', 'Content Writer']);
  const [invitePassword, setInvitePassword] = useState(() => generateStrongPassword());
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [inviteCustomModules, setInviteCustomModules] = useState<AppModule[]>([]);

  // Managers and supervisory options helper
  const superAdminUsers = useMemo(
    () => users.filter((u) => isSuperAdminAccount(u) || Object.values(u.roleAssignments || {}).includes('Super Admin')),
    [users]
  );
  const websiteAdminUsers = useMemo(
    () => users.filter((u) => !superAdminUsers.some((sa) => sa.id === u.id) && Object.values(u.roleAssignments || {}).includes('Website Admin')),
    [users, superAdminUsers]
  );
  const standardReportOptions = useMemo(() => {
    return [
      '',
      '—',
      'Super Admin',
      'Website Admin',
      'Editorial Lead',
      ...superAdminUsers.map((u) => `${u.name} (Super Admin)`),
      ...websiteAdminUsers.map((u) => `${u.name} (Website Admin)`),
    ];
  }, [superAdminUsers, websiteAdminUsers]);

  const handleInviteRoleChange = (newRole: UserRole | '') => {
    setInviteRole(newRole);
    if (newRole === 'Developer') {
      setInviteReportsTo('Website Admin');
      setInviteReportsToCustom('');
    }
    if (newRole === 'Super Admin') {
      setInviteWebsiteId('all');
      setInviteReportsTo('—');
      setInviteReportsToCustom('');
    } else if (inviteWebsiteId === 'all') {
      setInviteWebsiteId('');
      setInviteReportsTo('');
      setInviteReportsToCustom('');
    } else if (newRole === 'Website Admin' || newRole === 'Role Admin') {
      setInviteReportsTo('Super Admin');
      setInviteReportsToCustom('');
    } else if (newRole) {
      setInviteReportsTo('Website Admin');
      setInviteReportsToCustom('');
    } else {
      setInviteReportsTo('');
      setInviteReportsToCustom('');
    }
    if (newRole) {
      setInviteCustomModules(getDefaultRoleModules(newRole));
    } else {
      setInviteCustomModules([]);
    }
  };

  const toggleInviteModule = (modId: AppModule) => {
    setInviteCustomModules((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId]
    );
  };

  const resetInviteModulesToDefault = () => {
    if (inviteRole) {
      setInviteCustomModules(getDefaultRoleModules(inviteRole));
    } else {
      setInviteCustomModules([]);
    }
  };

  const handleOpenInviteModal = () => {
    setInviteName('');
    setInviteEmail('');
    setInviteWebsiteId('');
    setInviteRole('');
    setInviteReportsTo('');
    setInviteReportsToCustom('');
    setInviteCustomModules([]);
    setInvitePassword(generateStrongPassword());
    setShowInvitePassword(false);
    setIsInviteOpen(true);
  };

  const isInviteFormValid = Boolean(
    inviteName.trim() &&
    inviteEmail.trim() &&
    /\S+@\S+\.\S+/.test(inviteEmail.trim()) &&
    inviteRole &&
    (inviteRole === 'Super Admin' || inviteWebsiteId)
  );

  // Edit User Form state (Supports multi-tenant role assignment)
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editRoleAssignments, setEditRoleAssignments] = useState<Record<string, UserRole>>({});
  const [editAddWebsiteId, setEditAddWebsiteId] = useState<string>('');
  const [editAddRole, setEditAddRole] = useState<UserRole | ''>('');
  const [editReportsTo, setEditReportsTo] = useState<string>('');
  const [editReportsToCustom, setEditReportsToCustom] = useState<string>('');
  const [editManagedRoles, setEditManagedRoles] = useState<UserRole[]>(['Editor', 'Content Writer']);
  const [editStatus, setEditStatus] = useState<'active' | 'suspended'>('active');
  const [editCustomModules, setEditCustomModules] = useState<AppModule[]>([]);
  const [isSavingUserEdit, setIsSavingUserEdit] = useState(false);

  const handleUpdateTenantRole = (siteId: string, role: UserRole) => {
    setEditRoleAssignments((prev) => ({
      ...prev,
      [siteId]: role,
    }));
  };

  const handleRemoveTenantRole = (siteId: string) => {
    setEditRoleAssignments((prev) => {
      const copy = { ...prev };
      delete copy[siteId];
      return copy;
    });
  };

  const handleAddTenantRole = () => {
    if (!editAddWebsiteId || !editAddRole) {
      if (!editAddWebsiteId) {
        showNotification('Please select a website to assign.', 'warning');
      } else if (!editAddRole) {
        showNotification('Please select a role for this website.', 'warning');
      }
      return;
    }
    setEditRoleAssignments((prev) => {
      if (editAddWebsiteId === 'all') {
        return { all: editAddRole as UserRole };
      }
      const next = { ...prev };
      if (next['all']) {
        delete next['all'];
      }
      next[editAddWebsiteId] = editAddRole as UserRole;
      return next;
    });
    // Reset inputs cleanly to unselected state
    setEditAddWebsiteId('');
    setEditAddRole('');
  };

  const toggleEditModule = (modId: AppModule) => {
    setEditCustomModules((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId]
    );
  };

  const resetEditModulesToDefault = () => {
    const defaultMods = new Set<AppModule>();
    const roles = Object.values(editRoleAssignments);
    if (roles.length === 0) roles.push('Content Writer');
    roles.forEach((r) => {
      getDefaultRoleModules(r).forEach((m) => defaultMods.add(m));
    });
    setEditCustomModules(Array.from(defaultMods));
  };

  // Share Credentials Modal (WhatsApp / Email / Copy)
  const [shareModalData, setShareModalData] = useState<{ user: UserAccount; website?: Website; tempPassword?: string } | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [showSharePassword, setShowSharePassword] = useState(true);

  const handleShareWhatsApp = (user: UserAccount, site?: Website, password?: string) => {
    const text = getInvitationText(user, site, password);
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailDispatchStatus, setEmailDispatchStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleShareEmail = async (user: UserAccount, site?: Website, password?: string) => {
    setIsSendingEmail(true);
    setEmailDispatchStatus(null);
    try {
      const activePwd = password || user.tempPassword;
      const res = await sendUserCredentials(user.id, activePwd, user.email);
      if (res.success) {
        const msg = `Account credentials successfully dispatched via AWS SES to ${user.email}`;
        setEmailDispatchStatus({ type: 'success', message: msg });
        showNotification(msg, 'success');
      } else {
        const msg = res.message || 'Failed to dispatch email via AWS SES';
        setEmailDispatchStatus({ type: 'error', message: msg });
        showNotification(msg, 'warning');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send credentials email via AWS SES';
      setEmailDispatchStatus({ type: 'error', message: msg });
      showNotification(msg, 'error');
    } finally {
      setIsSendingEmail(false);
    }
  };

  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const handleResetUserPassword = async (userId: string) => {
    setIsResettingPassword(true);
    try {
      const res = await resetUserPassword(userId);
      if (res.success && res.tempPassword) {
        setShareModalData((prev) => prev ? { ...prev, tempPassword: res.tempPassword } : null);
        showNotification(`New temporary password generated & dispatched via AWS SES: ${res.tempPassword}`, 'success');
      }
    } finally {
      setIsResettingPassword(false);
    }
  };

  const handleCopyInvite = (user: UserAccount, site?: Website, password?: string) => {
    const text = getInvitationText(user, site, password);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2500);
  };

  const handleOpenEdit = (u: UserAccount, preselectedWebsiteId?: string) => {
    if (isRootSuperAdminAccount(u) && !isSuperAdmin) {
      showNotification('Root Super Admin account is permanently protected.', 'warning');
      return;
    }
    setEditingUser(u);
    let initialAssignments = { ...(u.roleAssignments || {}) };
    const isAllSuper = isSuperAdminAccount(u) || (Object.keys(initialAssignments).length > 0 && Object.values(initialAssignments).every((r) => r === 'Super Admin'));
    if (isAllSuper && (initialAssignments['all'] === 'Super Admin' || Object.keys(initialAssignments).length > 1)) {
      initialAssignments = { all: 'Super Admin' };
    }
    if (preselectedWebsiteId && !initialAssignments[preselectedWebsiteId] && !initialAssignments['all']) {
      initialAssignments[preselectedWebsiteId] = allowedRoles[0] || 'Content Writer';
    }
    setEditRoleAssignments(initialAssignments);

    // Prepare candidate website for next addition - Keep empty unselected
    setEditAddWebsiteId('');
    setEditAddRole('');

    const firstRole = Object.values(initialAssignments)[0] || allowedRoles[0] || 'Content Writer';
    setEditManagedRoles(u.managedRoles && u.managedRoles.length > 0 ? u.managedRoles : ['Editor', 'Content Writer']);
    setEditStatus(u.status);
    const currentRep = (u.reportsTo || '').trim();
    if (currentRep && !standardReportOptions.includes(currentRep)) {
      setEditReportsTo('custom');
      setEditReportsToCustom(currentRep);
    } else {
      setEditReportsTo(currentRep);
      setEditReportsToCustom('');
    }
    setEditCustomModules(
      u.customModules && u.customModules.length > 0
        ? [...u.customModules]
        : getDefaultRoleModules(firstRole)
    );
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || isSavingUserEdit) return;

    if (isRootSuperAdminAccount(editingUser) && !isSuperAdmin) {
      showNotification('Root Super Admin account is permanently protected.', 'warning');
      setEditingUser(null);
      return;
    }

    if (Object.keys(editRoleAssignments).length === 0) {
      showNotification('User must have at least one assigned website.', 'warning');
      return;
    }

    setIsSavingUserEdit(true);
    try {
      const hasRoleAdmin = Object.values(editRoleAssignments).includes('Role Admin');
      const effectiveEditReportsTo = editReportsTo === 'custom'
        ? editReportsToCustom.trim()
        : editReportsTo;

      await updateUser(editingUser.id, {
        roleAssignments: editRoleAssignments,
        managedRoles: hasRoleAdmin ? (editManagedRoles.length > 0 ? editManagedRoles : (['Editor', 'Content Writer'] as UserRole[])) : undefined,
        customModules: editCustomModules,
        status: editStatus,
        reportsTo: effectiveEditReportsTo,
      });

      showNotification(`Updated website role assignments and permissions for ${editingUser.name}`, 'success');
      setEditingUser(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update user';
      showNotification(msg, 'error');
    } finally {
      setIsSavingUserEdit(false);
    }
  };

  const handleTabChange = (tab: 'hierarchy' | 'directory' | 'matrix') => {
    setActiveTab(tab);
    setParam('tab', tab === 'hierarchy' ? null : tab);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim() || !inviteRole || (!inviteWebsiteId && inviteRole !== 'Super Admin') || isSubmittingInvite) {
      if (!inviteName.trim() || !inviteEmail.trim()) {
        showNotification('Please provide both name and email.', 'warning');
      } else if (!/\S+@\S+\.\S+/.test(inviteEmail.trim())) {
        showNotification('Please provide a valid email address.', 'warning');
      } else if (!inviteRole) {
        showNotification('Please select an assigned role.', 'warning');
      } else if (!inviteWebsiteId && inviteRole !== 'Super Admin') {
        showNotification('Please select a website assignment scope.', 'warning');
      }
      return;
    }

    setIsSubmittingInvite(true);
    const assignedTempPassword = invitePassword.trim() || generateStrongPassword();
    const assignedManagedRoles: UserRole[] | undefined = inviteRole === 'Role Admin' 
      ? (inviteManagedRoles.length > 0 ? inviteManagedRoles : (['Editor', 'Content Writer'] as UserRole[]))
      : undefined;

    const isSuper = inviteRole === 'Super Admin';
    const effectiveSiteId = isSuper ? 'all' : inviteWebsiteId;
    const initialRoleAssignments: Record<string, UserRole> = {};
    if (isSuper) {
      initialRoleAssignments['all'] = 'Super Admin';
      websites.forEach((w) => {
        initialRoleAssignments[w.id] = 'Super Admin';
      });
    } else {
      initialRoleAssignments[effectiveSiteId] = inviteRole as UserRole;
    }

    const effectiveReportsTo = inviteReportsTo === 'custom'
      ? inviteReportsToCustom.trim()
      : (inviteReportsTo || (isSuper ? '—' : ''));

    const newUser: UserAccount = {
      id: `usr-${Date.now()}`,
      name: inviteName.trim(),
      email: inviteEmail.trim().toLowerCase(),
      avatar: '/uploads/avatars/avatar-default.webp',
      role: inviteRole as UserRole,
      roleAssignments: initialRoleAssignments,
      managedRoles: assignedManagedRoles,
      customModules: inviteCustomModules,
      reportsTo: effectiveReportsTo,
      tempPassword: assignedTempPassword,
      status: 'active',
      lastLoginIp: '',
      createdAt: new Date().toISOString(),
    };

    try {
      const createdUser = await addUser(newUser);
      showNotification(`Created account for ${inviteName} as ${inviteRole}`, 'success');
      setIsInviteOpen(false);

      // Immediately trigger Credentials Share Modal so admin can dispatch via WhatsApp or Email
      const targetSite = websites.find((w) => w.id === inviteWebsiteId) || websites[0];
      setShareModalData({
        user: (createdUser as UserAccount) || newUser,
        website: targetSite,
        tempPassword: assignedTempPassword,
      });

      // Reset inputs with freshly generated password for next action
      setInviteName('');
      setInviteEmail('');
      setInviteWebsiteId('');
      setInviteRole('');
      setInviteCustomModules([]);
      setInvitePassword(generateStrongPassword());
      setInviteManagedRoles(['Editor', 'Content Writer']);
    } catch {
      // Error notification is handled by store
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchesSearch = u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
      if (!matchesSearch) return false;
    }
    if (roleFilter !== 'all') {
      const roles = [u.role, ...(u.roles || []), ...Object.values(u.roleAssignments || {})];
      if (!roles.includes(roleFilter as UserRole)) return false;
    }
    if (tenantFilter !== 'all') {
      const isSuper = isSuperAdminAccount(u);
      const siteIds = Object.keys(u.roleAssignments || {});
      if (!isSuper && !siteIds.includes('all') && !siteIds.includes(tenantFilter)) return false;
    }
    return true;
  });

  // Segregate Super Admins (Global Governance)
  const superAdmins = useMemo(() => users.filter((u) => isSuperAdminAccount(u)), [users]);
  const nonSuperUsers = useMemo(() => users.filter((u) => !isSuperAdminAccount(u)), [users]);

  // Role Badge Color Mapping
  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'Super Admin':
        return 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
      case 'Website Admin':
        return 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
      case 'Role Admin':
        return 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      case 'Editor':
        return 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800';
      case 'Content Writer':
        return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      case 'Publisher':
        return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      case 'SEO Manager':
        return 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800';
      case 'Developer':
        return 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800';
      default:
        return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-200/80 dark:border-indigo-800/60 shadow-xs">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              Team Roles &amp; Permissions
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Manage organization members, website role assignments, and permissions.
            </p>
          </div>
        </div>

        {canManageUsers(activeRole) && (
          <button
            onClick={handleOpenInviteModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm hover:shadow transition-all cursor-pointer self-start sm:self-auto"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invite Team Member</span>
          </button>
        )}
      </div>

      {/* Executive Metric Cards Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#0f172a] p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Members</span>
            <span className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 font-mono">
            {users.length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Active across organization
          </p>
        </div>

        <div className="bg-white dark:bg-[#0f172a] p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Accounts</span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-2 font-mono">
            {users.filter((u) => u.status === 'active').length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Authorized to sign in
          </p>
        </div>

        <div className="bg-white dark:bg-[#0f172a] p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Administrators</span>
            <span className="p-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400">
              <Crown className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black text-purple-600 dark:text-purple-400 mt-2 font-mono">
            {users.filter((u) => isSuperAdminAccount(u) || Object.values(u.roleAssignments || {}).some((r) => r === 'Website Admin' || r === 'Role Admin')).length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Super &amp; Website Admins
          </p>
        </div>

        <div className="bg-white dark:bg-[#0f172a] p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Websites Covered</span>
            <span className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400">
              <Globe className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black text-sky-600 dark:text-sky-400 mt-2 font-mono">
            {websites.length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Connected websites
          </p>
        </div>
      </div>

      {/* Primary Navigation Tabs & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-2 sm:p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-fit scrollbar-none">
          <button
            onClick={() => handleTabChange('directory')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'directory'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Member Directory ({filteredUsers.length !== users.length ? `${filteredUsers.length} of ${users.length}` : users.length})</span>
          </button>

          <button
            onClick={() => handleTabChange('hierarchy')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'hierarchy'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>By Website Hierarchy</span>
          </button>

          <button
            onClick={() => handleTabChange('matrix')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'matrix'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Permissions Table</span>
          </button>
        </div>

        {/* Global Search & Filters */}
        <div className="flex flex-col sm:flex-row items-center gap-2 w-full sm:w-auto">
          {activeTab === 'directory' && (
            <>
              {/* Role Filter */}
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all cursor-pointer w-full sm:w-auto"
              >
                <option value="all">All Roles</option>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              {/* Website Filter */}
              <select
                value={tenantFilter}
                onChange={(e) => setTenantFilter(e.target.value)}
                className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all cursor-pointer w-full sm:w-auto"
              >
                <option value="all">All Websites</option>
                {websites.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </>
          )}

          {/* Search */}
          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by name or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: DELEGATED TEAM HIERARCHY (EXECUTIVE VIEW)                  */}
      {/* ===================================================================== */}
      {activeTab === 'hierarchy' && (
        <div className="space-y-6">
          {/* Super Administrators */}
          {isSuperAdmin && superAdmins.length > 0 && (
            <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-purple-600 text-white flex items-center justify-center shadow-xs">
                    <Crown className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Super Administrators
                    </h2>
                  </div>
                </div>
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60">
                  Global Scope
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {superAdmins.map((admin) => (
                  <div 
                    key={admin.id}
                    className="bg-slate-50/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {renderUserAvatar(admin.avatar, admin.name, 'w-9 h-9 text-xs')}
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {admin.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                          {admin.email}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shrink-0 ml-2">
                      Super Admin
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Websites & Assigned Teams */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-500" />
                  <span>Websites &amp; Assigned Teams</span>
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {visibleWebsites.map((site) => {
                // Find the Website Admin for this site
                const websiteAdmin = users.find((u) => 
                  u.roleAssignments?.[site.id] === 'Website Admin'
                );

                // Find all team members assigned under this site (excluding Super Admins & the Website Admin)
                const teamMembers = users.filter((u) => 
                  !isSuperAdminAccount(u) &&
                  u.roleAssignments?.[site.id] && 
                  u.roleAssignments?.[site.id] !== 'Website Admin' &&
                  !Object.values(u.roleAssignments || {}).includes('Super Admin')
                );

                return (
                  <div 
                    key={site.id}
                    className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs flex flex-col justify-between transition-all hover:border-slate-300 dark:hover:border-slate-700"
                  >
                    {/* Tenant Header */}
                    <div className="p-4 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-indigo-500" />
                          <span>{site.domain}</span>
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                          Active
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {site.name}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        {site.description}
                      </p>
                    </div>

                    {/* Website Admin (Lead Tier) */}
                    <div className="p-4 border-b border-slate-100 dark:border-slate-800/60 bg-indigo-50/20 dark:bg-indigo-950/10">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-2 flex items-center justify-between">
                        <span>Website Administrator</span>
                        <Shield className="w-3 h-3" />
                      </div>

                      {websiteAdmin ? (
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {renderUserAvatar(websiteAdmin.avatar, websiteAdmin.name, 'w-9 h-9 text-xs')}
                            <div className="min-w-0">
                              <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                                {websiteAdmin.name}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                {websiteAdmin.email}
                              </div>
                            </div>
                          </div>

                          <button
                            onClick={() => setInspectingWebsite(site)}
                            className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition-colors cursor-pointer border border-indigo-200 dark:border-indigo-800/80 shrink-0 ml-2"
                            title="Inspect & Manage Team"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                          No Website Admin assigned yet
                        </div>
                      )}
                    </div>

                    {/* Delegated Team Roster Under This Website Admin */}
                    <div className="p-4 flex-1 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          Assigned Team ({teamMembers.length})
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Managed by {websiteAdmin ? websiteAdmin.name.split(' ')[0] : 'Admin'}
                        </span>
                      </div>

                      {teamMembers.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                          No editorial members assigned yet.
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {teamMembers.map((member) => {
                            const memberRole = member.roleAssignments?.[site.id] || 'Member';
                            return (
                              <div
                                key={member.id}
                                className="flex items-center justify-between p-2 rounded-xl bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/60 dark:border-slate-800/60 text-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {renderUserAvatar(member.avatar, member.name, 'w-7 h-7 text-[10px]')}
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-white truncate text-[11px]">
                                      {member.name}
                                    </div>
                                    <div className="text-[10px] text-slate-400 font-mono truncate">
                                      {member.email}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                  <div className="text-right">
                                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${getRoleBadge(memberRole)}`}>
                                      {memberRole}
                                    </span>
                                    {memberRole === 'Role Admin' && member.managedRoles && member.managedRoles.length > 0 && (
                                      <div className="text-[9px] text-blue-600 dark:text-blue-400 font-medium mt-0.5">
                                        Manages: {member.managedRoles.join(', ')}
                                      </div>
                                    )}
                                  </div>
                                  {canManageUsers(activeRole) && (
                                    <>
                                      <button
                                        onClick={() => {
                                          setShareModalData({
                                            user: member,
                                            website: site,
                                            tempPassword: member.tempPassword || '',
                                          });
                                        }}
                                        className="p-1 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                                        title="Share Credentials via WhatsApp / Email"
                                      >
                                        <Share2 className="w-3 h-3" />
                                      </button>
                                      <button
                                        onClick={() => handleOpenEdit(member, site.id)}
                                        className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                        title="Edit Member Role"
                                      >
                                        <Edit3 className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Card Footer */}
                    <div className="p-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/30 flex items-center justify-between">
                      <button
                        onClick={() => setInspectingWebsite(site)}
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Manage Delegated Team</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>

                      {canManageUsers(activeRole) && (
                        <button
                          onClick={() => {
                            setInviteName('');
                            setInviteEmail('');
                            setInviteWebsiteId(site.id);
                            setInviteRole('');
                            setInviteCustomModules([]);
                            setInvitePassword(generateStrongPassword());
                            setShowInvitePassword(false);
                            setIsInviteOpen(true);
                          }}
                          className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Add to {site.name.split(' ')[0]}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: ALL MEMBERS (STREAMLINED ROSTER DIRECTORY)                  */}
      {/* ===================================================================== */}
      {activeTab === 'directory' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Member Directory
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-500">
              {filteredUsers.length} total members
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold min-w-[200px]">Team Member</th>
                  <th className="py-3 px-4 font-semibold min-w-[240px]">Role Assignments</th>
                  <th className="py-3 px-4 font-semibold min-w-[160px]">Reports To</th>
                  <th className="py-3 px-4 font-semibold min-w-[100px]">Status</th>
                  <th className="py-3 px-4 font-semibold text-right min-w-[110px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {isLoadingUsers ? (
                  [...Array(6)].map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800" />
                          <div className="space-y-1.5 flex-1">
                            <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-24" />
                            <div className="h-2.5 bg-slate-100 dark:bg-slate-850 rounded w-32" />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-20" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-28" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-14" />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <div className="w-6 h-6 bg-slate-200 dark:bg-slate-800 rounded" />
                          <div className="w-6 h-6 bg-slate-200 dark:bg-slate-800 rounded" />
                        </div>
                      </td>
                    </tr>
                  ))
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                      No members match your search.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const assignedTenants = Object.entries(u.roleAssignments || {});
                    const isGlobalSuper = isSuperAdminAccount(u) || Object.values(u.roleAssignments || {}).includes('Super Admin');
                    const isAnyWebsiteAdmin = Object.values(u.roleAssignments || {}).includes('Website Admin');

                    // Determine delegation line
                    let delegationText = u.reportsTo?.trim();
                    if (!delegationText) {
                      if (isGlobalSuper) {
                        delegationText = '—';
                      } else if (isAnyWebsiteAdmin) {
                        delegationText = 'Super Admin';
                      } else {
                        const siteId = assignedTenants[0]?.[0];
                        const siteLead = siteId ? users.find((lead) => lead.roleAssignments?.[siteId] === 'Website Admin') : null;
                        delegationText = siteLead ? `Website Admin (${siteLead.name})` : 'Website Admin';
                      }
                    }

                    return (
                      <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            {renderUserAvatar(u.avatar, u.name, 'w-8 h-8 text-xs')}
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-white">{u.name}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">{u.email}</div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          {(() => {
                            if (isGlobalSuper) {
                              const defaultMods = getDefaultRoleModules('Super Admin');
                              const customUnlocked = u.customModules?.filter((m) => !defaultMods.includes(m)) || [];
                              return (
                                <div className="flex flex-col items-start gap-1">
                                  <span
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shadow-2xs"
                                    title={`Network Super Admin · Full governance across all ${websites.length} tenant websites`}
                                  >
                                    <Crown className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                                    <span>Super Admin</span>
                                    <span className="text-[10px] font-normal text-purple-500 dark:text-purple-400 font-mono pl-1 border-l border-purple-200 dark:border-purple-800/80">
                                      All Websites ({websites.length})
                                    </span>
                                  </span>
                                  {customUnlocked.length > 0 && (
                                    <span
                                      className="inline-flex items-center gap-1 text-[9px] font-semibold text-indigo-600 dark:text-indigo-400 pl-0.5"
                                      title={`Unlocked custom modules: ${customUnlocked.join(', ')}`}
                                    >
                                      <Unlock className="w-2.5 h-2.5" />
                                      <span>+{customUnlocked.length} unlocked ({customUnlocked.join(', ')})</span>
                                    </span>
                                  )}
                                </div>
                              );
                            }

                            if (assignedTenants.length === 0) {
                              return (
                                <span className="text-slate-400 dark:text-slate-500 text-xs italic">
                                  No website assigned
                                </span>
                              );
                            }

                            // Group non-super assignments by role dynamically
                            const roleMap = new Map<UserRole, { id: string; name: string }[]>();
                            assignedTenants.forEach(([siteId, role]) => {
                              const site = websites.find((w) => w.id === siteId);
                              const siteName = siteId === 'all' ? 'All Websites' : (site?.name || siteId);
                              if (!roleMap.has(role)) {
                                roleMap.set(role, []);
                              }
                              roleMap.get(role)!.push({ id: siteId, name: siteName });
                            });

                            const roleGroups = Array.from(roleMap.entries());
                            const allDefaultMods = new Set<AppModule>();
                            roleGroups.forEach(([role]) => {
                              getDefaultRoleModules(role).forEach((m) => allDefaultMods.add(m));
                            });
                            const customUnlocked = u.customModules?.filter((m) => !allDefaultMods.has(m)) || [];

                            return (
                              <div className="flex flex-col gap-1.5 max-w-sm">
                                {roleGroups.map(([role, sites]) => {
                                  const isRoleAdmin = role === 'Role Admin';
                                  const allSiteNames = sites.map((s) => s.name).join(', ');

                                  return (
                                    <div key={role} className="flex flex-col items-start gap-0.5">
                                      <div className="flex items-center gap-1.5 flex-nowrap min-w-0 max-w-full">
                                        <span
                                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${getRoleBadge(role)}`}
                                        >
                                          {role}
                                        </span>

                                        <span className="text-slate-400 dark:text-slate-500 text-[10px] shrink-0 font-normal">
                                          on
                                        </span>

                                        {sites.length === 1 ? (
                                          <span
                                            className="text-slate-700 dark:text-slate-300 text-xs font-medium truncate max-w-[180px]"
                                            title={sites[0].name}
                                          >
                                            {sites[0].name}
                                          </span>
                                        ) : sites.length === 2 ? (
                                          <span
                                            className="text-slate-700 dark:text-slate-300 text-xs font-medium truncate max-w-[210px]"
                                            title={allSiteNames}
                                          >
                                            {sites[0].name}, {sites[1].name}
                                          </span>
                                        ) : (
                                          <div className="flex items-center gap-1 min-w-0">
                                            <span
                                              className="text-slate-700 dark:text-slate-300 text-xs font-medium truncate max-w-[130px]"
                                              title={allSiteNames}
                                            >
                                              {sites[0].name}
                                            </span>
                                            <span
                                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-mono border border-slate-200 dark:border-slate-700 cursor-help shrink-0"
                                              title={`Assigned to ${sites.length} websites: ${allSiteNames}`}
                                            >
                                              +{sites.length - 1} more
                                            </span>
                                          </div>
                                        )}
                                      </div>

                                      {isRoleAdmin && u.managedRoles && u.managedRoles.length > 0 && (
                                        <span className="text-[9px] text-blue-600 dark:text-blue-400 font-medium pl-0.5">
                                          Manages: {u.managedRoles.join(', ')}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}

                                {customUnlocked.length > 0 && (
                                  <span
                                    className="inline-flex items-center gap-1 text-[9px] font-semibold text-indigo-600 dark:text-indigo-400 pl-0.5"
                                    title={`Unlocked: ${customUnlocked.join(', ')}`}
                                  >
                                    <Unlock className="w-2.5 h-2.5" />
                                    <span>+{customUnlocked.length} unlocked ({customUnlocked.join(', ')})</span>
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400 text-xs">
                          <div className="flex items-center gap-1.5">
                            <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{delegationText}</span>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          {(() => {
                            const targetIsSuperAdmin = isSuperAdminAccount(u);
                            const targetIsRootSuperAdmin = isRootSuperAdminAccount(u);
                            const canManageThisUser = canManageUsers(activeRole) && (!targetIsSuperAdmin || isSuperAdmin) && !targetIsRootSuperAdmin;

                            if (canManageThisUser) {
                              return (
                                <button
                                  onClick={() => {
                                    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
                                    updateUser(u.id, { status: nextStatus });
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold cursor-pointer border text-[11px] transition-colors ${
                                    u.status === 'active'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400'
                                  }`}
                                >
                                  {u.status === 'active' ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Active</span>
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="w-3 h-3" />
                                      <span>Suspended</span>
                                    </>
                                  )}
                                </button>
                              );
                            }

                            return (
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border text-[11px] select-none ${
                                  u.status === 'active'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400'
                                }`}
                                title={targetIsRootSuperAdmin ? 'Root Super Admin master account is permanently Active (Protected)' : undefined}
                              >
                                {u.status === 'active' ? (
                                  <>
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Active</span>
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="w-3 h-3" />
                                    <span>Suspended</span>
                                  </>
                                )}
                              </span>
                            );
                          })()}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {(() => {
                              const targetIsSuperAdmin = isSuperAdminAccount(u);
                              const targetIsRootSuperAdmin = isRootSuperAdminAccount(u);
                              const isSelf = currentUser?.id === u.id;
                              const primarySiteId = Object.keys(u.roleAssignments || {})[0];
                              const site = websites.find((w) => w.id === primarySiteId) || websites[0];

                              // CRITICAL SECURITY SHIELD: Root Super Admin cannot be deleted or modified
                              if (targetIsRootSuperAdmin) {
                                return (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      onClick={() => {
                                        setShareModalData({
                                          user: u,
                                          website: site,
                                          tempPassword: u.tempPassword || '',
                                        });
                                      }}
                                      title="Share Credentials (Email / WhatsApp)"
                                      className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-600 dark:text-emerald-400 transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800/60"
                                    >
                                      <Share2 className="w-3.5 h-3.5" />
                                    </button>
                                    <span
                                      title="Root Super Admin is permanently protected against deletion, role alteration, and suspension."
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-900/40 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 text-[10px] font-bold select-none tracking-wide"
                                    >
                                      <Crown className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                                      <span>Root Admin</span>
                                    </span>
                                  </div>
                                );
                              }

                              const canManageThisUser = canManageUsers(activeRole) && (!targetIsSuperAdmin || isSuperAdmin);

                              if (!canManageThisUser) {
                                return (
                                  <span className="text-[11px] text-slate-400 italic">Protected</span>
                                );
                              }

                              return (
                                <>
                                  <button
                                    onClick={() => {
                                      setShareModalData({
                                        user: u,
                                        website: site,
                                        tempPassword: u.tempPassword || '',
                                      });
                                    }}
                                    title="Share Credentials (Email / WhatsApp)"
                                    className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-600 dark:text-emerald-400 transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800/60"
                                  >
                                    <Share2 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    onClick={() => handleOpenEdit(u)}
                                    title="Edit Role Assignment"
                                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>

                                  {!isSelf && (
                                    <button
                                      disabled={deletingUserId === u.id}
                                      onClick={() => handleDeleteUser(u.id, u.name)}
                                      title="Revoke Member"
                                      className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 transition-colors cursor-pointer border border-rose-200 dark:border-rose-800/60 disabled:opacity-50"
                                    >
                                      <Trash2 className={`w-3.5 h-3.5 ${deletingUserId === u.id ? 'animate-spin' : ''}`} />
                                    </button>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: RBAC ENTITLEMENT MATRIX                                     */}
      {/* ===================================================================== */}
      {activeTab === 'matrix' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs space-y-4">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-500" />
              Team Roles &amp; Permissions Table
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold min-w-[200px]">Permission Scope</th>
                  {ALL_ROLES.map((role) => (
                    <th key={role} className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                      {role}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {PERMISSIONS_MATRIX.map((perm) => (
                  <tr key={perm.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{perm.label}</div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">{perm.id}</div>
                    </td>

                    {ALL_ROLES.map((role) => {
                      const isAllowed = perm.allowedRoles.includes(role);
                      return (
                        <td key={role} className="py-3 px-3 text-center">
                          {isAllowed ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800/60 text-slate-300 dark:text-slate-600">
                              <X className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: INSPECT WEBSITE ADMIN DELEGATED TEAM                           */}
      {/* ===================================================================== */}
      {inspectingWebsite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl p-6 relative space-y-5 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {inspectingWebsite.name} — Team Members
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">
                    {inspectingWebsite.domain}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectingWebsite(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer text-xs font-bold"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Lead Administrator Card */}
            {(() => {
              const leadAdmin = users.find((u) => u.roleAssignments?.[inspectingWebsite.id] === 'Website Admin');
              return (
                <div className="p-4 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {renderUserAvatar(leadAdmin?.avatar, leadAdmin?.name || 'Lead Admin', 'w-10 h-10 text-sm')}
                    <div>
                      <div className="text-[10px] uppercase font-bold text-indigo-600 dark:text-indigo-400">
                        Website Administrator
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white text-xs">
                        {leadAdmin ? leadAdmin.name : 'No Website Admin Assigned'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {leadAdmin ? leadAdmin.email : 'Unassigned'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700">
                    Website Admin
                  </span>
                </div>
              );
            })()}

            {/* Subordinate Team Members List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900 dark:text-white">
                  Assigned Team Members
                </span>
                {canManageUsers(activeRole) && (
                  <button
                    onClick={() => {
                      setInviteName('');
                      setInviteEmail('');
                      setInviteWebsiteId(inspectingWebsite.id);
                      setInviteRole('');
                      setInviteCustomModules([]);
                      setInvitePassword(generateStrongPassword());
                      setShowInvitePassword(false);
                      setInspectingWebsite(null);
                      setIsInviteOpen(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>Invite Member to {inspectingWebsite.name.split(' ')[0]}</span>
                  </button>
                )}
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80 max-h-60 overflow-y-auto">
                {users.filter(u => !isSuperAdminAccount(u) && u.roleAssignments?.[inspectingWebsite.id] && u.roleAssignments?.[inspectingWebsite.id] !== 'Website Admin').length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    No members assigned to this website yet.
                  </div>
                ) : (
                  users
                    .filter(u => !isSuperAdminAccount(u) && u.roleAssignments?.[inspectingWebsite.id] && u.roleAssignments?.[inspectingWebsite.id] !== 'Website Admin')
                    .map(member => (
                      <div key={member.id} className="p-3 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors text-xs">
                        <div className="flex items-center gap-3">
                          {renderUserAvatar(member.avatar, member.name, 'w-8 h-8 text-xs')}
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{member.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{member.email}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="text-right">
                            <span className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-md border ${getRoleBadge(member.roleAssignments?.[inspectingWebsite.id] || 'Editor')}`}>
                              {member.roleAssignments?.[inspectingWebsite.id] || 'Member'}
                            </span>
                            {member.roleAssignments?.[inspectingWebsite.id] === 'Role Admin' && member.managedRoles && member.managedRoles.length > 0 && (
                              <div className="text-[9px] text-blue-600 dark:text-blue-400 font-medium mt-0.5">
                                Manages: {member.managedRoles.join(', ')}
                              </div>
                            )}
                          </div>
                          {canManageUsers(activeRole) && (
                            <>
                              <button
                                onClick={() => {
                                  setShareModalData({
                                    user: member,
                                    website: inspectingWebsite,
                                    tempPassword: member.tempPassword || '',
                                  });
                                }}
                                className="p-1 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                                title="Share Credentials via WhatsApp / Email"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                              </button>
                              {(!isRootSuperAdminAccount(member) || isSuperAdmin) && (
                                <button
                                  onClick={() => {
                                    setInspectingWebsite(null);
                                    handleOpenEdit(member, inspectingWebsite.id);
                                  }}
                                  className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                  title="Edit Member Role"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setInspectingWebsite(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs cursor-pointer hover:bg-slate-200"
              >
                Close View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: INVITE MEMBER                                                  */}
      {/* ===================================================================== */}
      {isInviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh] my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
            {/* Sticky Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-[#0f172a]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Invite Organization Member
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Configure member account, website access, and custom module access
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteOpen(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-xs font-bold"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form id="invite-user-form" onSubmit={handleInviteSubmit} className="flex-1 overflow-y-auto p-6 space-y-4.5 custom-scrollbar text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Rachel Green"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email Address <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="rachel@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-slate-900 dark:text-slate-100 font-mono placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Assigned Role <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={inviteRole}
                    onChange={(e) => handleInviteRoleChange(e.target.value as UserRole)}
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 focus:outline-none"
                  >
                    <option value="" disabled>Select assigned role...</option>
                    {allowedRoles.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Website Assignment Scope <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={inviteRole === 'Super Admin' ? 'all' : inviteWebsiteId}
                    disabled={inviteRole === 'Super Admin' || !inviteRole}
                    onChange={(e) => setInviteWebsiteId(e.target.value)}
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 focus:outline-none disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {inviteRole === 'Super Admin' ? (
                      <option value="all">All Websites (Network Wide / Global)</option>
                    ) : (
                      <>
                        <option value="" disabled>Select website scope...</option>
                        {isSuperAdmin && (
                          <option value="all">All Websites (Network Wide / Global)</option>
                        )}
                        {visibleWebsites.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.domain})
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>
              </div>

              {/* Reports To (Supervisor / Direct Lead) */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Reports To (Reporting Line / Supervisor)
                </label>
                <select
                  value={
                    inviteReportsTo === 'custom' || (!standardReportOptions.includes(inviteReportsTo) && inviteReportsTo)
                      ? 'custom'
                      : inviteReportsTo
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setInviteReportsTo(val);
                    if (val !== 'custom') {
                      setInviteReportsToCustom('');
                    }
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 focus:outline-none"
                >
                  <option value="">Select supervisor / reporting line...</option>
                  <option value="—">— (Independent / No Manager)</option>
                  <optgroup label="Standard Roles">
                    <option value="Super Admin">Super Admin</option>
                    <option value="Website Admin">Website Admin (Site Lead)</option>
                    <option value="Editorial Lead">Editorial Lead</option>
                  </optgroup>
                  {superAdminUsers.length > 0 && (
                    <optgroup label="Super Admins">
                      {superAdminUsers.map((u) => (
                        <option key={u.id} value={`${u.name} (Super Admin)`}>
                          {u.name} (Super Admin)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {websiteAdminUsers.length > 0 && (
                    <optgroup label="Website Admins">
                      {websiteAdminUsers.map((u) => (
                        <option key={u.id} value={`${u.name} (Website Admin)`}>
                          {u.name} (Website Admin)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="custom">Other / Custom Name...</option>
                </select>

                {(inviteReportsTo === 'custom' || (!standardReportOptions.includes(inviteReportsTo) && inviteReportsTo)) && (
                  <input
                    type="text"
                    placeholder="Enter manager name or designation (e.g. Rahul Verma - Head of Content)"
                    value={inviteReportsTo === 'custom' ? inviteReportsToCustom : inviteReportsTo}
                    onChange={(e) => {
                      setInviteReportsTo('custom');
                      setInviteReportsToCustom(e.target.value);
                    }}
                    className="mt-2 w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 focus:outline-none text-xs"
                  />
                )}
              </div>

              {/* Plugin & Module Capabilities with Super Admin Granular Unlock */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="font-bold text-slate-800 dark:text-slate-200 text-xs flex items-center gap-1.5">
                      <Boxes className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Module Permissions &amp; Feature Access for &ldquo;{inviteRole}&rdquo;</span>
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Super Admin can click any module below to grant or customize access for this user.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {inviteCustomModules.length} of {PLUGIN_MODULES.length} Active
                    </span>
                    <button
                      type="button"
                      onClick={resetInviteModulesToDefault}
                      className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium cursor-pointer transition-colors"
                      title="Reset modules to role defaults"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Defaults</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {PLUGIN_MODULES.map((mod) => {
                    const isRoleDefault = inviteRole ? getDefaultRoleModules(inviteRole).includes(mod.id) : false;
                    const isCurrentlyAllowed = inviteCustomModules.includes(mod.id);
                    const isCustomUnlocked = isCurrentlyAllowed && !isRoleDefault;
                    const ModIcon = mod.icon;

                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => toggleInviteModule(mod.id)}
                        className={`group flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isCurrentlyAllowed
                            ? isCustomUnlocked
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700/80 text-slate-900 dark:text-white shadow-2xs hover:border-indigo-400'
                              : 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800/80 text-slate-900 dark:text-white shadow-2xs hover:border-emerald-400'
                            : 'bg-slate-100/50 dark:bg-slate-900/20 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className={`p-1.5 rounded-lg shrink-0 mt-0.5 transition-colors ${
                          isCurrentlyAllowed
                            ? isCustomUnlocked
                              ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400'
                              : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-200/60 dark:bg-slate-800 text-slate-400'
                        }`}>
                          <ModIcon className="w-3.5 h-3.5" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-xs leading-snug truncate">
                              {mod.name}
                            </span>
                            {isCurrentlyAllowed ? (
                              isCustomUnlocked ? (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 uppercase tracking-wider shrink-0">
                                  <Unlock className="w-2.5 h-2.5" />
                                  <span>Unlocked</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 uppercase tracking-wider shrink-0">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>Active</span>
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider shrink-0 group-hover:bg-indigo-100 dark:group-hover:bg-indigo-950/80 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
                                <Lock className="w-2.5 h-2.5" />
                                <span>Locked</span>
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5 line-clamp-1">
                            {mod.desc}
                          </p>
                          <div className="mt-1 flex items-center gap-1 text-[9px] font-semibold">
                            {isCurrentlyAllowed ? (
                              isCustomUnlocked ? (
                                <span className="text-indigo-600 dark:text-indigo-400">Custom Unlocked</span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400">Role Default</span>
                              )
                            ) : (
                              <span className="text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                                Click to unlock
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Role Admin Managed Roles Scope */}
              {inviteRole === 'Role Admin' && (
                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 space-y-2.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-blue-950 dark:text-blue-200 text-xs flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Role Admin Managed Scope (Administer Which Roles?)</span>
                    </label>
                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                      {inviteManagedRoles.length} selected
                    </span>
                  </div>

                  {/* Preset Shortcuts */}
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setInviteManagedRoles(['Editor', 'Content Writer'])}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        inviteManagedRoles.length === 2 && inviteManagedRoles.includes('Editor') && inviteManagedRoles.includes('Content Writer')
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                      }`}
                    >
                      Editorial &amp; Writing
                    </button>
                    <button
                      type="button"
                      onClick={() => setInviteManagedRoles(['Content Writer'])}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        inviteManagedRoles.length === 1 && inviteManagedRoles.includes('Content Writer')
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                      }`}
                    >
                      Writers Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setInviteManagedRoles(['Editor', 'Content Writer', 'SEO Manager', 'Publisher'])}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        inviteManagedRoles.length === 4
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                      }`}
                    >
                      All Contributor Roles
                    </button>
                  </div>

                  {/* Checkbox Grid */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {DELEGATABLE_ROLES.map(({ role, label }) => {
                      const isChecked = inviteManagedRoles.includes(role);
                      return (
                        <label
                          key={role}
                          className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-white dark:bg-slate-900 border-blue-400 dark:border-blue-700 text-slate-900 dark:text-white font-medium shadow-2xs'
                              : 'bg-transparent border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 hover:bg-white/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              if (isChecked) {
                                if (inviteManagedRoles.length > 1) {
                                  setInviteManagedRoles(inviteManagedRoles.filter((r) => r !== role));
                                }
                              } else {
                                setInviteManagedRoles([...inviteManagedRoles, role]);
                              }
                            }}
                            className="rounded text-blue-600 focus:ring-blue-500"
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Access Credentials & Temporary Password */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 dark:text-slate-200 text-xs flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Temporary Password &amp; Login ID</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setInvitePassword(generateStrongPassword())}
                    className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Regenerate</span>
                  </button>
                </div>

                <div className="relative">
                  <input
                    type={showInvitePassword ? 'text' : 'password'}
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    required
                    placeholder="Initial Temporary Password"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-3.5 pr-20 py-2 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowInvitePassword(!showInvitePassword)}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      title={showInvitePassword ? 'Hide password' : 'Show password'}
                    >
                      {showInvitePassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(invitePassword);
                        showNotification('Password copied to clipboard', 'info');
                      }}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      title="Copy password"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-[11px] text-slate-400">
                  User Login ID: <strong className="font-mono text-slate-700 dark:text-slate-300">{inviteEmail || 'user@company.com'}</strong>
                </div>
              </div>
            </form>

            {/* Sticky Fixed Footer */}
            <div className="flex items-center justify-end gap-2.5 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 shrink-0 backdrop-blur-xs">
              <button
                type="button"
                onClick={() => setIsInviteOpen(false)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 font-medium cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="invite-user-form"
                disabled={!isInviteFormValid || isSubmittingInvite}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-white font-bold text-xs cursor-pointer shadow-xs flex items-center gap-1.5 transition-colors"
                title={!isInviteFormValid ? 'Please fill name, valid email, select role and website scope' : 'Create user and generate invitation'}
              >
                {isSubmittingInvite ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{isSubmittingInvite ? 'Creating...' : 'Create & Generate Invitation'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: EDIT USER ROLE & SCOPE                                         */}
      {/* ===================================================================== */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh] my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
            {/* Sticky Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-[#0f172a]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Edit Role &amp; Module Access
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Update website access and custom module permissions for {editingUser.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-xs font-bold"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form id="edit-user-form" onSubmit={handleSaveUserEdit} className="flex-1 overflow-y-auto p-6 space-y-4.5 custom-scrollbar text-xs">
              {/* Member Card Snapshot */}
              <div className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                {renderUserAvatar(editingUser.avatar, editingUser.name, 'w-10 h-10 text-sm')}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900 dark:text-white text-xs truncate">
                    {editingUser.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    {editingUser.email}
                  </div>
                </div>
                <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase ${
                  editingUser.status === 'active'
                    ? 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800'
                    : 'bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-300 dark:border-rose-800'
                }`}>
                  {editingUser.status}
                </span>
              </div>

              {/* Multi-Tenant Website Scopes & Role Assignments */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800">
                  <div>
                    <label className="font-bold text-slate-800 dark:text-slate-200 text-xs flex items-center gap-1.5">
                      <Network className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                      <span>Assigned Websites &amp; Roles</span>
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Control which websites this user has access to and their exact role per website.
                    </p>
                  </div>
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {Object.keys(editRoleAssignments).length} Assigned
                  </span>
                </div>

                {/* List of currently assigned websites */}
                <div className="space-y-2">
                  {Object.entries(editRoleAssignments).length === 0 ? (
                    <div className="p-3 text-center text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-900/40">
                      No websites assigned yet. Please assign at least one website below.
                    </div>
                  ) : (
                    Object.entries(editRoleAssignments).map(([siteId, role]) => {
                      const site = websites.find((w) => w.id === siteId);
                      const siteName = siteId === 'all' ? 'All Websites (Network Wide)' : (site?.name || siteId);
                      const siteDomain = siteId === 'all' ? 'Global Network Scope' : (site?.domain || '');

                      return (
                        <div
                          key={siteId}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-750 shadow-2xs"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-md bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                              <Globe className="w-3.5 h-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                {siteName}
                              </div>
                              {siteDomain && (
                                <div className="text-[10px] text-slate-400 font-mono truncate">
                                  {siteDomain}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              value={role}
                              onChange={(e) => handleUpdateTenantRole(siteId, e.target.value as UserRole)}
                              className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
                            >
                              {allowedRoles.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => handleRemoveTenantRole(siteId)}
                              title="Revoke access to this website"
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Inline form to assign another website */}
                {editRoleAssignments['all'] ? (
                  <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                    <div className="p-2.5 rounded-lg bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 text-xs text-purple-700 dark:text-purple-300 flex items-center gap-2">
                      <Crown className="w-4 h-4 shrink-0 text-purple-600 dark:text-purple-400" />
                      <span>This user has Network-Wide access covering all websites. Remove &quot;All Websites&quot; above if you wish to restrict them to specific websites only.</span>
                    </div>
                  </div>
                ) : visibleWebsites.filter((w) => !editRoleAssignments[w.id]).length > 0 && (
                  <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                    <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      + Add Website Scope to this User:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-6">
                        <select
                          value={editAddWebsiteId}
                          onChange={(e) => setEditAddWebsiteId(e.target.value)}
                          className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                        >
                          <option value="" disabled>Select website...</option>
                          {isSuperAdmin && !editRoleAssignments['all'] && (
                            <option value="all">All Websites (Network Wide)</option>
                          )}
                          {visibleWebsites
                            .filter((w) => !editRoleAssignments[w.id])
                            .map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.name} ({w.domain})
                              </option>
                            ))}
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <select
                          value={editAddRole}
                          disabled={!editAddWebsiteId}
                          onChange={(e) => setEditAddRole(e.target.value as UserRole)}
                          className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <option value="" disabled>Select role...</option>
                          {allowedRoles.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={handleAddTenantRole}
                          disabled={!editAddWebsiteId || !editAddRole}
                          className="w-full h-full py-1.5 px-2 bg-red-600 hover:bg-red-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1 shadow-2xs transition-colors cursor-pointer"
                          title={!editAddWebsiteId || !editAddRole ? 'Please select both website and role to assign' : 'Assign website scope'}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Assign</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Plugin & Module Capabilities with Super Admin Granular Unlock */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="font-bold text-slate-800 dark:text-slate-200 text-xs flex items-center gap-1.5">
                      <Boxes className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Module Permissions &amp; Feature Access</span>
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Super Admin can click any module below to grant or customize access for this user.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {editCustomModules.length} of {PLUGIN_MODULES.length} Active
                    </span>
                    <button
                      type="button"
                      onClick={resetEditModulesToDefault}
                      className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium cursor-pointer transition-colors"
                      title="Reset modules to role defaults"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Defaults</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {PLUGIN_MODULES.map((mod) => {
                    const isRoleDefault = Object.values(editRoleAssignments).some((r) =>
                      getDefaultRoleModules(r).includes(mod.id)
                    );
                    const isCurrentlyAllowed = editCustomModules.includes(mod.id);
                    const isCustomUnlocked = isCurrentlyAllowed && !isRoleDefault;
                    const ModIcon = mod.icon;

                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => toggleEditModule(mod.id)}
                        className={`group flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isCurrentlyAllowed
                            ? isCustomUnlocked
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700/80 text-slate-900 dark:text-white shadow-2xs hover:border-indigo-400'
                              : 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800/80 text-slate-900 dark:text-white shadow-2xs hover:border-emerald-400'
                            : 'bg-slate-100/50 dark:bg-slate-900/20 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className={`p-1.5 rounded-lg shrink-0 mt-0.5 transition-colors ${
                          isCurrentlyAllowed
                            ? isCustomUnlocked
                              ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400'
                              : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-200/60 dark:bg-slate-800 text-slate-400'
                        }`}>
                          <ModIcon className="w-3.5 h-3.5" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-xs leading-snug truncate">
                              {mod.name}
                            </span>
                            {isCurrentlyAllowed ? (
                              isCustomUnlocked ? (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 uppercase tracking-wider shrink-0">
                                  <Unlock className="w-2.5 h-2.5" />
                                  <span>Unlocked</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 uppercase tracking-wider shrink-0">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>Active</span>
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider shrink-0 group-hover:bg-indigo-100 dark:group-hover:bg-indigo-950/80 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
                                <Lock className="w-2.5 h-2.5" />
                                <span>Locked</span>
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5 line-clamp-1">
                            {mod.desc}
                          </p>
                          <div className="mt-1 flex items-center gap-1 text-[9px] font-semibold">
                            {isCurrentlyAllowed ? (
                              isCustomUnlocked ? (
                                <span className="text-indigo-600 dark:text-indigo-400">Custom Unlocked</span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400">Role Default</span>
                              )
                            ) : (
                              <span className="text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                                Click to unlock
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Role Admin Managed Roles Scope in Edit Modal */}
              {Object.values(editRoleAssignments).includes('Role Admin') && (
                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 space-y-2.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-blue-950 dark:text-blue-200 text-xs flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Role Admin Managed Scope (Administer Which Roles?)</span>
                    </label>
                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                      {editManagedRoles.length} selected
                    </span>
                  </div>

                  {/* Preset Shortcuts */}
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setEditManagedRoles(['Editor', 'Content Writer'])}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        editManagedRoles.length === 2 && editManagedRoles.includes('Editor') && editManagedRoles.includes('Content Writer')
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                      }`}
                    >
                      Editorial &amp; Writing
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditManagedRoles(['Content Writer'])}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        editManagedRoles.length === 1 && editManagedRoles.includes('Content Writer')
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                      }`}
                    >
                      Writers Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditManagedRoles(['Editor', 'Content Writer', 'SEO Manager', 'Publisher'])}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                        editManagedRoles.length === 4
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                      }`}
                    >
                      All Contributor Roles
                    </button>
                  </div>

                  {/* Checkbox Grid */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {DELEGATABLE_ROLES.map(({ role, label }) => {
                      const isChecked = editManagedRoles.includes(role);
                      return (
                        <label
                          key={role}
                          className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-white dark:bg-slate-900 border-blue-400 dark:border-blue-700 text-slate-900 dark:text-white font-medium shadow-2xs'
                              : 'bg-transparent border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 hover:bg-white/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              if (isChecked) {
                                if (editManagedRoles.length > 1) {
                                  setEditManagedRoles(editManagedRoles.filter((r) => r !== role));
                                }
                              } else {
                                setEditManagedRoles([...editManagedRoles, role]);
                              }
                            }}
                            className="rounded text-blue-600 focus:ring-blue-500"
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Reports To (Supervisor / Direct Lead) */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Reports To (Reporting Line / Supervisor)
                </label>
                <select
                  value={
                    editReportsTo === 'custom' || (!standardReportOptions.includes(editReportsTo) && editReportsTo)
                      ? 'custom'
                      : editReportsTo
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditReportsTo(val);
                    if (val !== 'custom') {
                      setEditReportsToCustom('');
                    }
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 focus:outline-none text-xs"
                >
                  <option value="">Select supervisor / reporting line...</option>
                  <option value="—">— (Independent / No Manager)</option>
                  <optgroup label="Standard Roles">
                    <option value="Super Admin">Super Admin</option>
                    <option value="Website Admin">Website Admin (Site Lead)</option>
                    <option value="Editorial Lead">Editorial Lead</option>
                  </optgroup>
                  {superAdminUsers.length > 0 && (
                    <optgroup label="Super Admins">
                      {superAdminUsers.map((u) => (
                        <option key={u.id} value={`${u.name} (Super Admin)`}>
                          {u.name} (Super Admin)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {websiteAdminUsers.length > 0 && (
                    <optgroup label="Website Admins">
                      {websiteAdminUsers.map((u) => (
                        <option key={u.id} value={`${u.name} (Website Admin)`}>
                          {u.name} (Website Admin)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="custom">Other / Custom Name...</option>
                </select>

                {(editReportsTo === 'custom' || (!standardReportOptions.includes(editReportsTo) && editReportsTo)) && (
                  <input
                    type="text"
                    placeholder="Enter manager name or designation (e.g. Rahul Verma - Head of Content)"
                    value={editReportsTo === 'custom' ? editReportsToCustom : editReportsTo}
                    onChange={(e) => {
                      setEditReportsTo('custom');
                      setEditReportsToCustom(e.target.value);
                    }}
                    className="mt-2 w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 focus:outline-none text-xs"
                  />
                )}
              </div>

              {/* Account Status */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Account Status
                </label>
                {isRootSuperAdminAccount(editingUser) ? (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/80 text-purple-800 dark:text-purple-300 text-xs font-semibold">
                    <Crown className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>Root Super Admin status is permanently Active (Protected against suspension).</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditStatus('active')}
                      className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                        editStatus === 'active'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Active Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditStatus('suspended')}
                      className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                        editStatus === 'suspended'
                          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      <span>Suspended</span>
                    </button>
                  </div>
                )}
              </div>
            </form>

            {/* Sticky Fixed Footer */}
            <div className="flex items-center justify-end gap-2.5 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 shrink-0 backdrop-blur-xs">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 font-medium cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="edit-user-form"
                disabled={isSavingUserEdit}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer shadow-xs transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {isSavingUserEdit ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving Changes...</span>
                  </>
                ) : (
                  <span>Save Changes</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: SHARE CREDENTIALS (WHATSAPP / EMAIL / COPY)                   */}
      {/* ===================================================================== */}
      {shareModalData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Credentials &amp; Onboarding Invitation
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Share login details directly with {shareModalData.user.name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShareModalData(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer text-xs font-bold"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Credentials Card */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-3 font-sans text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Assigned Website:</span>
                <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-500" />
                  {shareModalData.website?.name || 'Jupsoft Cloud & ERP'} ({shareModalData.website?.domain || 'cloud.jupsoft.com'})
                </span>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Assigned Role:</span>
                <div className="text-right">
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${getRoleBadge(
                    (shareModalData.user.roleAssignments[shareModalData.website?.id || ''] || shareModalData.user.roleAssignments['all'] || 'Editor') as UserRole
                  )}`}>
                    {shareModalData.user.roleAssignments[shareModalData.website?.id || ''] || shareModalData.user.roleAssignments['all']}
                  </span>
                  {shareModalData.user.managedRoles && shareModalData.user.managedRoles.length > 0 && (
                    <div className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold mt-0.5">
                      Manages: {shareModalData.user.managedRoles.join(', ')}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Login URL:</span>
                <span className="font-mono text-slate-800 dark:text-slate-200 text-[11px]">
                  {typeof window !== 'undefined' ? `${window.location.origin}/login` : 'https://cloud.jupsoft.com/login'}
                </span>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Login ID / Email:</span>
                <span className="font-mono text-slate-900 dark:text-white font-semibold">
                  {shareModalData.user.email}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Temporary Password:</span>
                {(shareModalData.tempPassword || shareModalData.user.tempPassword) ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-900 dark:text-white font-bold bg-white dark:bg-slate-800 px-2 py-1 rounded border border-slate-200 dark:border-slate-700">
                      {showSharePassword ? (shareModalData.tempPassword || shareModalData.user.tempPassword) : '••••••••••••'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSharePassword(!showSharePassword)}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      title={showSharePassword ? 'Hide password' : 'Show password'}
                    >
                      {showSharePassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const pwd = shareModalData.tempPassword || shareModalData.user.tempPassword || '';
                        if (navigator.clipboard?.writeText) {
                          navigator.clipboard.writeText(pwd).catch(() => {});
                        }
                        showNotification('Password copied to clipboard', 'info');
                      }}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      title="Copy password"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResetUserPassword(shareModalData.user.id)}
                      disabled={isResettingPassword}
                      className="p-1 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer disabled:opacity-50"
                      title="Regenerate new temporary password"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isResettingPassword ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleResetUserPassword(shareModalData.user.id)}
                    disabled={isResettingPassword}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shadow-xs"
                  >
                    {isResettingPassword ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                    <span>Generate Password</span>
                  </button>
                )}
              </div>
            </div>

            {/* Share Actions */}
            <div className="space-y-2 pt-1">
              {emailDispatchStatus && (
                <div
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border ${
                    emailDispatchStatus.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {emailDispatchStatus.type === 'success' ? (
                    <Check className="w-4 h-4 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{emailDispatchStatus.message}</span>
                </div>
              )}
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Quick Dispatch Options:
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* WhatsApp Button */}
                <button
                  type="button"
                  disabled={!shareModalData.tempPassword && !shareModalData.user.tempPassword}
                  onClick={() => handleShareWhatsApp(shareModalData.user, shareModalData.website, shareModalData.tempPassword || shareModalData.user.tempPassword)}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors cursor-pointer shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <MessageSquare className="w-4 h-4 fill-current" />
                  <span>Share via WhatsApp</span>
                </button>

                {/* Email Button */}
                <button
                  type="button"
                  disabled={isSendingEmail || (!shareModalData.tempPassword && !shareModalData.user.tempPassword)}
                  onClick={() => handleShareEmail(shareModalData.user, shareModalData.website, shareModalData.tempPassword || shareModalData.user.tempPassword)}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors cursor-pointer shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSendingEmail ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Sending via AWS SES...</span>
                    </>
                  ) : (
                    <>
                      <Mail className="w-4 h-4" />
                      <span>Send via Email (AWS SES)</span>
                    </>
                  )}
                </button>
              </div>

              {/* Copy Text Button */}
              <button
                type="button"
                disabled={!shareModalData.tempPassword && !shareModalData.user.tempPassword}
                onClick={() => handleCopyInvite(shareModalData.user, shareModalData.website, shareModalData.tempPassword || shareModalData.user.tempPassword)}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs transition-colors cursor-pointer border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {copiedShare ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Invitation Copied to Clipboard!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Full Invitation Message</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setEmailDispatchStatus(null);
                  setShareModalData(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 font-semibold text-xs cursor-pointer shadow-xs"
              >
                Done &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={deleteModalState.isOpen}
        title="Revoke Member Access"
        itemName={deleteModalState.userName}
        itemType="user account"
        message={`Are you sure you want to revoke access for ${deleteModalState.userName}? Their website role assignments will be removed and they will no longer be able to log in.`}
        confirmText="Revoke Access"
        isLoading={Boolean(deletingUserId)}
        onConfirm={handleConfirmDeleteUser}
        onClose={() => setDeleteModalState({ isOpen: false, userId: '', userName: '' })}
      />
    </div>
  );
};
