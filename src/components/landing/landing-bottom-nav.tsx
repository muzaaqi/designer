import { useEffect, useState } from 'react'
import {
  InfoIcon,
  ListChecksIcon,
  SofaIcon,
  UsersIcon,
} from 'lucide-react'
import {
  BottomNavigation,
  BottomNavigationItem,
  BottomNavigationItemIcon,
  BottomNavigationItemLabel,
  BottomNavigationList,
} from '@/components/ui/bottom-navigation'

export const MOBILE_BOTTOM_NAV_ITEMS = [
  { label: 'Ruang', href: '#rooms', icon: SofaIcon },
  { label: 'Desainer', href: '#designers', icon: UsersIcon },
  { label: 'Alur', href: '#how', icon: ListChecksIcon },
  { label: 'Tentang', href: '#about', icon: InfoIcon },
] as const

export function LandingBottomNav() {
  const [activeSection, setActiveSection] = useState<string>('')

  useEffect(() => {
    const sectionIds = MOBILE_BOTTOM_NAV_ITEMS.map((item) =>
      item.href.slice(1),
    )

    const updateActiveFromScroll = () => {
      const scrollTop = window.scrollY
      if (scrollTop < 180) {
        setActiveSection('')
        return
      }

      const nearBottom =
        window.innerHeight + scrollTop >=
        document.documentElement.scrollHeight - 64
      if (nearBottom) {
        setActiveSection('#about')
        return
      }

      const probeY = scrollTop + window.innerHeight * 0.4
      let current = ''
      for (const id of sectionIds) {
        const el = document.getElementById(id)
        if (!el) continue
        const top = el.getBoundingClientRect().top + scrollTop
        if (probeY >= top) {
          current = `#${id}`
        }
      }
      setActiveSection(current)
    }

    updateActiveFromScroll()
    window.addEventListener('scroll', updateActiveFromScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', updateActiveFromScroll)
    }
  }, [])

  const handleValueChange = (details: { value: string }) => {
    setActiveSection(details.value)
    const targetId = details.value.replace(/^#/, '')
    const target = document.getElementById(targetId)
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' })
    }
  }

  return (
    <div className="md:hidden">
      <BottomNavigation
        value={activeSection}
        onValueChange={handleValueChange}
      >
        <BottomNavigationList aria-label="Navigasi utama">
          {MOBILE_BOTTOM_NAV_ITEMS.map((item) => {
            const NavIcon = item.icon
            return (
              <BottomNavigationItem key={item.href} value={item.href}>
                <BottomNavigationItemIcon>
                  <NavIcon />
                </BottomNavigationItemIcon>
                <BottomNavigationItemLabel>
                  {item.label}
                </BottomNavigationItemLabel>
              </BottomNavigationItem>
            )
          })}
        </BottomNavigationList>
      </BottomNavigation>
    </div>
  )
}
