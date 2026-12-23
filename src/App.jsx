import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, BarChart3, Bell, ChevronDown, ClipboardList,
  Download, FileText, Filter, Home, LocateFixed, Menu, Plus,
  RefreshCw, Search, Settings, Upload, User, Wifi, WifiOff, X,
  Eye, EyeOff, LockKeyhole, Mail,
} from 'lucide-react'
import { db } from './db'
import { syncOutbox, hasRealConnection } from './syncEngine'
import { getSession, signIn, signOut, supabase } from './auth'

const seedReports = [
  { id: 'AV-2026-0248', title: 'Fuga principal en avenida central', sector: 'San Félix', zone: 'Zona 3 - Central', priority: 'Alta', status: 'Pendiente', date: '2026-12-15', time: '08:42', type: 'Fuga de tubería', address: 'Av. Las Américas, sector 4', assignee: 'Equipo Norte' },
  { id: 'AV-2026-0247', title: 'Baja presión por reparación', sector: 'Castellana', zone: 'Zona 2 - Norte', priority: 'Media', status: 'En proceso', date: '2026-12-15', time: '07:15', type: 'Baja presión', address: 'Calle Monte Bello', assignee: 'Brigada 7' },
  { id: 'AV-2026-0246', title: 'Tubería rota frente al sector', sector: 'Alta Vista', zone: 'Zona 1 - Oeste', priority: 'Alta', status: 'Resuelto', date: '2026-12-14', time: '18:30', type: 'Tubería rota', address: 'Av. Leopoldo Sucre', assignee: 'Equipo Sur' },
  { id: 'AV-2026-0245', title: 'Sin suministro en edificio', sector: 'Villa Asia', zone: 'Zona 4 - Este', priority: 'Baja', status: 'Pendiente', date: '2026-12-14', time: '16:05', type: 'Sin agua', address: 'Conjunto Villa Asia', assignee: 'Sin asignar' },
  { id: 'AV-2026-0244', title: 'Motor de bombeo fuera de servicio', sector: 'Curagua', zone: 'Zona Oeste', priority: 'Alta', status: 'En proceso', date: '2026-12-14', time: '14:20', type: 'Avería de motor/bomba', address: 'Estación de bombeo Curagua', assignee: 'Mecánica de bombas' },
  { id: 'AV-2026-0243', title: 'Falta de suministro en sector completo', sector: 'Castillito', zone: 'Zona Este', priority: 'Alta', status: 'Pendiente', date: '2026-12-14', time: '10:45', type: 'Falta de suministro por sector', address: 'Sector Castillito y zonas adyacentes', assignee: 'Sin asignar' },
]

function IconButton({ label, children, onClick, className = '' }) {
  return <button className={`icon-button ${className}`} title={label} aria-label={label} onClick={onClick}>{children}</button>
}

export default function App() {
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [view, setView] = useState('inicio')
  const [reports, setReports] = useState(seedReports)
  const [outbox, setOutbox] = useState([])
  const [online, setOnline] = useState(navigator.onLine)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('Todos')
  const [menuOpen, setMenuOpen] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [toast, setToast] = useState('')

  useEffect(() => {
    getSession()
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setAuthLoading(false))

    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine)
      if (navigator.onLine) syncOutbox().catch(() => {})
    }
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    Promise.all([db.reports.toArray(), db.outbox.toArray()]).then(([saved, queued]) => {
      if (saved.length) setReports(saved)
      setOutbox(queued)
    }).catch(() => {})
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 2800)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const interval = setInterval(() => {
      if (navigator.onLine) syncOutbox().catch(() => {})
    }, 30000)
    return () => clearInterval(interval)
  }, [])

  const filtered = useMemo(() => reports.filter(report => {
    const query = search.toLowerCase()
    const matchesSearch = !query || [report.id, report.codigo_correlativo, report.codigo_visual, report.title, report.sector, report.address].some(v => v?.toLowerCase().includes(query))
    return matchesSearch && (statusFilter === 'Todos' || report.status === statusFilter)
  }), [reports, search, statusFilter])

  const saveReport = async (form) => {
    const now = new Date()
    const id = crypto.randomUUID()
    const localSequence = String(reports.length + 249).padStart(6, '0')
    const localCode = `LOC-${now.getFullYear()}-${localSequence}`
    const report = {
      id,
      codigo_correlativo: localCode,
      codigo_visual: localCode,
      title: form.title, sector: form.sector, zone: form.zone,
      priority: form.priority, estado: 'ABIERTO', status: 'Pendiente', date: now.toISOString().slice(0, 10),
      time: now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: false }),
      type: form.type, address: form.address, assignee: 'Sin asignar',
      description: form.description,
      evidencias: form.evidencias || [],
      created_at_device: now.toISOString(),
      synced_at: null,
    }
    const next = [report, ...reports]
    setReports(next)
    await db.reports.put(report)
    const queueItem = {
      id,
      client_uuid: id,
      entity_name: 'averias',
      operation: 'UPSERT',
      payload: report,
      retry_count: 0,
      status: 'PENDIENTE',
      last_error: null,
      created_at: now.toISOString(),
    }
    await db.outbox.put(queueItem)
    setOutbox(prev => [queueItem, ...prev])
    setModalOpen(false)
    setToast(online ? 'Reporte guardado y enviado a la cola' : 'Reporte guardado sin conexión')
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      setToast('Sesión cerrada')
    } catch (error) {
      setToast(error.message)
    }
  }

  const sync = async () => {
    if (!(await hasRealConnection())) {
      setToast('Sin conexión real. Los datos seguirán pendientes.')
      return
    }
    if (!outbox.length) {
      setToast('No hay reportes pendientes')
      return
    }
    try {
      const synced = await syncOutbox((done, total) => setToast(`Sincronizando ${done}/${total}`))
      const queued = await db.outbox.toArray()
      setOutbox(queued)
      setToast(`${synced} reporte(s) sincronizado(s)`)
    } catch (error) {
      setToast(error.message)
    }
  }

  if (authLoading) {
    return <div className="auth-screen"><div className="auth-loading">Cargando sesión...</div></div>
  }

  if (!session) {
    return <LoginView onSignIn={signIn} />
  }

  const exportData = (format) => {
    const rows = filtered
    if (format === 'json') {
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
      downloadBlob(blob, 'averias.json')
    } else if (format === 'csv') {
      const headers = ['ID', 'Título', 'Tipo', 'Sector', 'Zona', 'Prioridad', 'Estado', 'Fecha', 'Hora', 'Dirección']
      const values = rows.map(r => [r.id, r.title, r.type, r.sector, r.zone, r.priority, r.status, r.date, r.time, r.address])
      const csv = [headers, ...values].map(row => row.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\n')
      downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), 'averias.csv')
    } else {
      window.print()
    }
  }

  const downloadBlob = (blob, name) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar sidebar-v5 ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><img src="/logo-hidroven.webp" alt="Hidroven" /></div>
          <div><strong>Averías AC</strong><span>Puerto Ordaz</span></div>
          <IconButton label="Cerrar menú" className="close-menu" onClick={() => setMenuOpen(false)}><X size={20} /></IconButton>
        </div>
        <nav>
          <button className={view === 'inicio' ? 'active' : ''} onClick={() => setView('inicio')}><Home size={19} />Inicio</button>
          <button className={view === 'reportes' ? 'active' : ''} onClick={() => setView('reportes')}><ClipboardList size={19} />Reportes<span className="nav-count">{reports.length}</span></button>
          <button className={view === 'mapa' ? 'active' : ''} onClick={() => setView('mapa')}><LocateFixed size={19} />Mapa del acueducto</button>
          <button className={view === 'estadisticas' ? 'active' : ''} onClick={() => setView('estadisticas')}><BarChart3 size={19} />Estadísticas</button>
        </nav>
        <div className="sidebar-footer">
          <button onClick={handleSignOut}><Settings size={18} />Cerrar sesión</button>
          <div className="user-card"><div className="avatar">{getInitials(session?.user?.email)}</div><div><strong>{session?.user?.email || 'Usuario'}</strong><span>Guardia Operativa</span></div></div>
        </div>
      </aside>
      {menuOpen && <div className="overlay" onClick={() => setMenuOpen(false)} />}

      <main>
        <header className="topbar">
          <div className="topbar-left">
            <IconButton label="Abrir menú" className="menu-button" onClick={() => setMenuOpen(true)}><Menu size={22} /></IconButton>
            <h1>{view === 'inicio' ? 'Panel de control' : view === 'reportes' ? 'Reportes de averías' : view === 'mapa' ? 'Mapa del acueducto Puerto Ordaz' : 'Estadísticas'}</h1>
          </div>
          <div className="topbar-actions">
            <div className={`sync-status ${online ? 'online' : 'offline'}`}>
              {online ? <Wifi size={16} /> : <WifiOff size={16} />}
              <span>{online ? 'Conectado' : 'Sin conexión'}</span>
            </div>
            <IconButton label="Sincronizar" onClick={sync} className={outbox.length ? 'sync-pending' : ''}><RefreshCw size={19} />{outbox.length > 0 && <b>{outbox.length}</b>}</IconButton>
            <IconButton label="Notificaciones"><Bell size={19} /><i /></IconButton>
            <div className="header-avatar">{getInitials(session?.user?.email)}</div>
          </div>
        </header>

        <div className="content">
          {view === 'inicio' && <Dashboard reports={reports} outbox={outbox} setView={setView} setModalOpen={setModalOpen} />}
          {view === 'reportes' && (
            <>
              <section className="page-heading">
                <div><p>Gestión operativa</p><h2>Listado de averías</h2></div>
                <button className="primary-button" onClick={() => setModalOpen(true)}><Plus size={18} />Nuevo reporte</button>
              </section>
              <section className="toolbar">
                <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por ID, sector o dirección..." /></div>
                <div className="filter-select"><Filter size={16} /><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option>Todos</option><option>Pendiente</option><option>En proceso</option><option>Resuelto</option></select><ChevronDown size={15} /></div>
                <div className="export-menu">
                  <button className="secondary-button"><Download size={17} />Exportar</button>
                  <div className="export-options">
                    <button onClick={() => exportData('csv')}>CSV</button>
                    <button onClick={() => exportData('json')}>JSON</button>
                    <button onClick={() => exportData('pdf')}>PDF / Imprimir</button>
                  </div>
                </div>
              </section>
              <section className="table-card">
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>ID / Avería</th><th>Sector</th><th>Prioridad</th><th>Estado</th><th>Fecha</th><th>Asignado</th><th></th></tr></thead>
                    <tbody>{filtered.map(report => (
                      <tr key={report.id}>
                        <td><strong>{report.codigo_visual || report.codigo_correlativo || report.id}</strong><span>{report.title}</span></td>
                        <td><strong>{report.sector}</strong><span>{report.zone}</span></td>
                        <td><Priority value={report.priority} /></td>
                        <td><Status value={report.status} /></td>
                        <td><strong>{report.date}</strong><span>{report.time}</span></td>
                        <td>{report.assignee}</td>
                        <td><button className="row-action">Ver</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <div className="table-footer"><span>Mostrando {filtered.length} de {reports.length} reportes</span><div><button disabled>Anterior</button><button className="page-active">1</button><button disabled>Siguiente</button></div></div>
              </section>
            </>
          )}
          {view === 'mapa' && <MapView />}
          {view === 'estadisticas' && <Statistics reports={reports} />}
        </div>
      </main>

      {modalOpen && <ReportModal onClose={() => setModalOpen(false)} onSave={saveReport} />}
      {toast && <div className="toast"><Wifi size={16} />{toast}</div>}
    </div>
  )
}

function getInitials(email) {
  if (!email) return 'US'
  const name = email.split('@')[0].replace(/[._-]+/g, ' ').trim()
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part.charAt(0).toUpperCase())
    .join('') || 'US'
}

function LoginView({ onSignIn }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async event => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      await onSignIn(email.trim(), password)
    } catch (signInError) {
      setError(signInError.message === 'Invalid login credentials'
        ? 'Correo o contraseña incorrectos'
        : signInError.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          <img src="/logo-hidroven.webp" alt="Hidroven" />
          <div><strong>Averías AC</strong><span>Puerto Ordaz</span></div>
        </div>
        <h1>Iniciar sesión</h1>
        <p>Accede con tu cuenta operativa.</p>
        <label>
          Correo electrónico
          <span className="auth-field">
            <Mail className="auth-field-icon" size={18} aria-hidden="true" />
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={event => setEmail(event.target.value)}
              placeholder="usuario@hidroven.com"
            />
          </span>
        </label>
        <label>
          Contraseña
          <span className="auth-field">
            <LockKeyhole className="auth-field-icon" size={18} aria-hidden="true" />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="Tu contraseña"
            />
            <button
              className="auth-password-toggle"
              type="button"
              onClick={() => setShowPassword(current => !current)}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button className="primary-button auth-submit" type="submit" disabled={loading}>
          {loading ? 'Ingresando...' : 'Ingresar'}
        </button>
        <div className="auth-security"><LockKeyhole size={14} aria-hidden="true" /> Acceso seguro para personal autorizado</div>
      </form>
    </main>
  )
}

function Priority({ value }) {
  return <span className={`priority ${value.toLowerCase()}`}><i />{value}</span>
}
function Status({ value }) {
  return <span className={`status ${value.toLowerCase().replace(' ', '-')}`}><i />{value}</span>
}

function Dashboard({ reports, outbox, setView, setModalOpen }) {
  const pending = reports.filter(r => r.status === 'Pendiente').length
  const process = reports.filter(r => r.status === 'En proceso').length
  const resolved = reports.filter(r => r.status === 'Resuelto').length
  return (
    <>
      <section className="page-heading">
        <div><p>Operaciones · 15 de diciembre 2026</p><h2>Buenos días, José</h2></div>
        <button className="primary-button" onClick={() => setModalOpen(true)}><Plus size={18} />Registrar avería</button>
      </section>
      <section className="kpi-grid">
        <Kpi icon={<ClipboardList />} label="Reportes totales" value={reports.length} detail="+2 desde ayer" color="blue" />
        <Kpi icon={<AlertTriangle />} label="Pendientes" value={pending} detail="Requieren asignación" color="orange" />
        <Kpi icon={<RefreshCw />} label="En proceso" value={process} detail="Equipos activos" color="purple" />
        <Kpi icon={<Wifi />} label="Resueltos" value={resolved} detail="Últimas 24 horas" color="green" />
      </section>
      <section className="dashboard-grid">
        <div className="panel">
          <div className="panel-header"><div><h3>Averías recientes</h3><p>Últimos movimientos registrados</p></div><button onClick={() => setView('reportes')}>Ver todos</button></div>
          <div className="recent-list">{reports.slice(0, 4).map(report => (
            <div className="recent-item" key={report.id}>
              <div className="recent-icon"><AlertTriangle size={17} /></div>
              <div className="recent-main"><strong>{report.title}</strong><span>{report.sector} · {report.codigo_visual || report.codigo_correlativo || report.id}</span></div>
              <Status value={report.status} />
              <small>{report.time}</small>
            </div>
          ))}</div>
        </div>
        <div className="panel summary-panel">
          <div className="panel-header"><div><h3>Estado de sincronización</h3><p>Datos locales y nube</p></div></div>
          <div className="sync-ring"><div><strong>{100 - outbox.length * 10}%</strong><span>Sincronizado</span></div></div>
          <div className="sync-details"><div><span><i className="dot green" />Sincronizados</span><strong>{Math.max(0, reports.length - outbox.length)}</strong></div><div><span><i className="dot orange" />Pendientes</span><strong>{outbox.length}</strong></div></div>
          <button className="full-button"><RefreshCw size={16} />Sincronizar ahora</button>
        </div>
      </section>
    </>
  )
}

function Kpi({ icon, label, value, detail, color }) {
  return <div className="kpi-card"><div className={`kpi-icon ${color}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div></div>
}

async function compressPhoto(file) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.65))
  const buffer = await blob.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  const hashSha256 = Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('')

  return {
    id: crypto.randomUUID(),
    mime_type: 'image/webp',
    size_bytes: blob.size,
    hash_sha256: hashSha256,
    blob,
  }
}

function ReportModal({ onClose, onSave }) {
  const [form, setForm] = useState({ title: '', sector: '', zone: '', type: '', priority: 'Media', address: '', description: '' })
  const [photos, setPhotos] = useState([])
  const [processing, setProcessing] = useState(false)
  const update = e => setForm({ ...form, [e.target.name]: e.target.value })
  const submit = async e => {
    e.preventDefault()
    setProcessing(true)
    await onSave({ ...form, evidencias: photos })
    setProcessing(false)
  }
  const selectPhotos = async e => {
    const selected = Array.from(e.target.files || []).slice(0, 5)
    setProcessing(true)
    try {
      const compressed = await Promise.all(selected.map(compressPhoto))
      setPhotos(compressed)
    } finally {
      setProcessing(false)
    }
  }
  return (
    <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <div className="modal-header"><div><p>Nueva incidencia</p><h2>Registrar avería</h2></div><IconButton label="Cerrar" onClick={onClose}><X size={20} /></IconButton></div>
        <div className="form-grid">
          <label className="full-field">Título del reporte<input required name="title" value={form.title} onChange={update} placeholder="Ej: Fuga de agua visible" /></label>
          <label>Tipo de avería<select required name="type" value={form.type} onChange={update}><option value="">Seleccionar</option><option>Fuga de tubería</option><option>Tubería rota</option><option>Baja presión</option><option>Sin agua</option><option>Daño en hidrante</option><option>Avería de motor/bomba</option><option>Motor o bomba fuera de servicio</option><option>Falta de suministro por sector</option></select></label>
          <label>Prioridad<select name="priority" value={form.priority} onChange={update}><option>Baja</option><option>Media</option><option>Alta</option></select></label>
          <label>Sector<select required name="sector" value={form.sector} onChange={update}><option value="">Seleccionar</option><option>Curagua</option><option>Caujaro</option><option>San Félix</option><option>Vista al Sol</option><option>Alta Vista</option><option>Los Olivos</option><option>Villa Asia</option><option>Unare</option><option>Castellana</option><option>Castillito</option><option>Otro sector de Puerto Ordaz</option></select></label>
          <label>Zona<select required name="zone" value={form.zone} onChange={update}><option value="">Seleccionar</option><option>Zona Oeste</option><option>Zona Norte</option><option>Zona Central</option><option>Zona Este</option><option>Corredor Curagua - Castillito</option></select></label>
          <label className="full-field">Dirección o punto de referencia<input required name="address" value={form.address} onChange={update} placeholder="Avenida, calle, sector..." /></label>
          <label className="full-field">Descripción<textarea name="description" value={form.description} onChange={update} placeholder="Detalles adicionales de la avería..." /></label>
          <label className="full-field">Evidencias fotográficas
            <input className="photo-input" type="file" accept="image/*" capture="environment" multiple onChange={selectPhotos} />
            <span className="photo-help">Máximo 5 fotos. Se optimizan a 1024 px y calidad WebP 65%.</span>
            {photos.length > 0 && <span className="photo-count">{photos.length} foto(s) lista(s) · {Math.round(photos.reduce((sum, photo) => sum + photo.size_bytes, 0) / 1024)} KB</span>}
          </label>
        </div>
        <div className="modal-footer"><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="submit" className="primary-button" disabled={processing}><Upload size={17} />{processing ? 'Procesando...' : 'Guardar reporte'}</button></div>
      </form>
    </div>
  )
}

function MapView() {
  const sectors = [
    ['Curagua', 'Corredor oeste', 'orange'],
    ['Caujaro', 'Sector del corredor', 'blue'],
    ['Castillito', 'Corredor este', 'green'],
  ]
  return <section className="map-layout"><div className="panel map-panel"><div className="map-grid"><div className="road r1" /><div className="road r2" /><div className="road r3" /><div className="road r4" />{sectors.map(([name, info, color], i) => <div className={`sector-pin ${color} pin${i}`} key={name}><LocateFixed size={18} /><b>{name}</b><span>{info}</span></div>)}</div></div><div className="panel sector-panel"><h3>Estado por sectores</h3>{sectors.map(([name, info, color]) => <div className="sector-row" key={name}><i className={color} /><div><strong>{name}</strong><span>{info}</span></div><ChevronDown size={16} /></div>)}</div></section>
}

function Statistics({ reports }) {
  const types = [
    ['Fugas de tubería', 32, 'orange'], ['Falta de suministro', 24, 'blue'], ['Averías de motor/bomba', 20, 'purple'], ['Baja presión', 16, 'green'], ['Otros', 8, 'blue']
  ]
  return <section className="stats-grid"><div className="panel chart-panel"><h3>Reportes por tipo</h3><div className="bars">{types.map(([name, value, color]) => <div className="bar-row" key={name}><span>{name}</span><div><i className={color} style={{ width: `${value}%` }} /></div><strong>{value}%</strong></div>)}</div></div><div className="panel"><h3>Resumen mensual</h3><div className="month-stats"><div><strong>{reports.length}</strong><span>Total</span></div><div><strong>{reports.filter(r => r.status === 'Resuelto').length}</strong><span>Resueltos</span></div><div><strong>{reports.filter(r => r.status === 'Pendiente').length}</strong><span>Pendientes</span></div></div></div></section>
}
