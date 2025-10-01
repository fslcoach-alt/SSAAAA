import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Trash2, Wand2, Save, RefreshCcw, Calendar, Users, BookOpen, DollarSign, Clock, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";

// Utilidades ---------------------------------------------------------------
const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const HOURS = Array.from({ length: 13 }, (_, i) => 8 + i); // 08..20
const pad = (n) => String(n).padStart(2, "0");
const slotId = (dayIdx, hour) => `${dayIdx}-${pad(hour)}:00`;

function csvEscape(val) {
  if (val == null) return "";
  const s = String(val);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// LocalStorage helpers -----------------------------------------------------
const LS_KEY = "sis-alumnos-planificador-v1";
const loadState = () => {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const saveState = (state) => localStorage.setItem(LS_KEY, JSON.stringify(state));

// Datos iniciales ----------------------------------------------------------
const seed = {
  profesores: [
    {
      id: crypto.randomUUID(),
      nombre: "Ana Pérez",
      tarifa: 7000,
      materiasHabilitadas: ["Matemática", "Física"],
      disponibilidad: [
        slotId(0, 9), slotId(0, 10), slotId(0, 11),
        slotId(2, 14), slotId(2, 15),
        slotId(4, 9), slotId(4, 10)
      ],
      activo: true,
      notas: "Preferente turno mañana."
    },
    {
      id: crypto.randomUUID(),
      nombre: "Bruno López",
      tarifa: 6500,
      materiasHabilitadas: ["Matemática", "Programación"],
      disponibilidad: [
        slotId(1, 8), slotId(1, 9), slotId(1, 10), slotId(3, 18), slotId(3, 19)
      ],
      activo: true,
      notas: "Puede cubrir tarde-noche."
    },
    {
      id: crypto.randomUUID(),
      nombre: "Carla Ruiz",
      tarifa: 8000,
      materiasHabilitadas: ["Física", "Química"],
      disponibilidad: [slotId(0, 15), slotId(0, 16), slotId(2, 10), slotId(2, 11), slotId(2, 12)],
      activo: true,
      notas: "Especialista en laboratorio."
    }
  ],
  materias: [
    { id: crypto.randomUUID(), nombre: "Matemática", horasSemanales: 4, notas: "1° año" },
    { id: crypto.randomUUID(), nombre: "Física", horasSemanales: 3, notas: "2° año" },
    { id: crypto.randomUUID(), nombre: "Programación", horasSemanales: 2, notas: "Taller" }
  ],
  asignaciones: [] // se llena con auto-asignador o manual
};

// Componentes UI -----------------------------------------------------------
function SectionTitle({ icon: Icon, title, subtitle }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <Icon className="h-5 w-5" />
        <h3 className="text-lg font-semibold">{title}</h3>
      </div>
      {subtitle && <span className="text-sm opacity-60">{subtitle}</span>}
    </div>
  );
}

function ChipsMulti({ options, values, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = values.includes(opt);
        return (
          <button
            key={opt}
            onClick={() =>
              onChange(
                active ? values.filter((v) => v !== opt) : [...values, opt]
              )
            }
            className={`px-3 py-1 rounded-2xl text-sm border transition ${
              active ? "bg-primary text-primary-foreground" : "hover:bg-muted"
            }`}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function AvailabilityPicker({ value, onChange }) {
  // value: array of slotIds
  const toggle = (id) => {
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  };
  return (
    <div className="border rounded-2xl overflow-hidden">
      <div className="grid" style={{ gridTemplateColumns: `120px repeat(${HOURS.length}, minmax(48px, 1fr))` }}>
        <div className="bg-muted p-2 text-sm font-medium">Día / Hora</div>
        {HOURS.map((h) => (
          <div key={h} className="bg-muted p-2 text-xs text-center">{pad(h)}:00</div>
        ))}
        {DAYS.map((day, di) => (
          <React.Fragment key={day}>
            <div className="bg-muted/50 p-2 text-sm font-medium flex items-center">{day}</div>
            {HOURS.map((h) => {
              const id = slotId(di, h);
              const active = value.includes(id);
              return (
                <button
                  key={id}
                  onClick={() => toggle(id)}
                  className={`h-10 border-l border-b text-xs ${
                    active ? "bg-primary/20" : "hover:bg-muted"
                  }`}
                  title={`${day} ${pad(h)}:00`}
                />
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

// Algoritmo simple de asignación -----------------------------------------
// Estrategia: Para cada materia, asignar en slots libres un docente habilitado
// priorizando tarifa más baja y disponibilidad. Se asigna en bloques de 1h.
function autoAsignar({ profesores, materias, asignacionesExistentes }) {
  // Clonar estructuras
  const asignaciones = [...asignacionesExistentes];

  // mapa de ocupación: slotId -> profesorId
  const ocupado = new Map();
  asignaciones.forEach((a) => ocupado.set(a.slotId, a.profesorId));

  // ordenar docentes por tarifa asc
  const profsOrdenados = [...profesores]
    .filter((p) => p.activo)
    .sort((a, b) => a.tarifa - b.tarifa);

  // recorrer materias
  materias.forEach((m) => {
    // contar horas ya asignadas a la materia
    const horasActuales = asignaciones.filter((a) => a.materia === m.nombre).length;
    let restantes = Math.max(0, m.horasSemanales - horasActuales);
    if (restantes === 0) return;

    // slots de la semana en orden (Lunes..Sábado, 8..20)
    const slotsSemana = DAYS.flatMap((_, di) => HOURS.map((h) => slotId(di, h)));

    for (const slot of slotsSemana) {
      if (restantes <= 0) break;
      if (ocupado.has(slot)) continue; // ya hay alguien

      // buscar el docente "más barato" que pueda dictar esta materia y tenga ese slot
      const candidato = profsOrdenados.find(
        (p) => p.materiasHabilitadas.includes(m.nombre) && p.disponibilidad.includes(slot)
      );
      if (!candidato) continue;

      // asignar
      asignaciones.push({
        id: crypto.randomUUID(),
        materia: m.nombre,
        profesorId: candidato.id,
        profesor: candidato.nombre,
        slotId: slot,
        tarifa: candidato.tarifa
      });
      ocupado.set(slot, candidato.id);
      restantes--;
    }
  });

  return asignaciones;
}

function calcularCostos(asignaciones) {
  // total semanal y por docente/materia
  const total = asignaciones.reduce((acc, a) => acc + (a.tarifa || 0), 0);
  const porDocente = {};
  const porMateria = {};
  for (const a of asignaciones) {
    porDocente[a.profesor] = (porDocente[a.profesor] || 0) + (a.tarifa || 0);
    porMateria[a.materia] = (porMateria[a.materia] || 0) + (a.tarifa || 0);
  }
  return { total, porDocente, porMateria };
}

function exportCSV(asignaciones) {
  const header = [
    "Materia",
    "Profesor",
    "Día",
    "Hora",
    "TarifaHora"
  ];
  const rows = asignaciones.map((a) => {
    const [dayIdx, hourStr] = a.slotId.split("-");
    return [a.materia, a.profesor, DAYS[Number(dayIdx)], hourStr, a.tarifa];
  });
  const csv = [header, ...rows]
    .map((r) => r.map(csvEscape).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `asignaciones_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// App principal ------------------------------------------------------------
export default function AdminDashboard({ onLogout }) {
  const stored = loadState();
  const [profesores, setProfesores] = useState(stored?.profesores || seed.profesores);
  const [materias, setMaterias] = useState(stored?.materias || seed.materias);
  const [asignaciones, setAsignaciones] = useState(stored?.asignaciones || seed.asignaciones);
  const [autoBalancearCostos, setAutoBalancearCostos] = useState(true);

  useEffect(() => {
    saveState({ profesores, materias, asignaciones });
  }, [profesores, materias, asignaciones]);

  const costos = useMemo(() => calcularCostos(asignaciones), [asignaciones]);

  const upsertProfesor = (p) => {
    setProfesores((prev) => {
      const idx = prev.findIndex((x) => x.id === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = p;
        return copy;
      }
      return [p, ...prev];
    });
  };

  const removeProfesor = (id) => setProfesores((prev) => prev.filter((p) => p.id !== id));

  const upsertMateria = (m) => {
    setMaterias((prev) => {
      const idx = prev.findIndex((x) => x.id === m.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = m;
        return copy;
      }
      return [m, ...prev];
    });
  };

  const removeMateria = (id) => setMaterias((prev) => prev.filter((m) => m.id !== id));

  const clearAsignacionesMateria = (nombre) =>
    setAsignaciones((prev) => prev.filter((a) => a.materia !== nombre));

  const clearAsignacionesProfesor = (id) =>
    setAsignaciones((prev) => prev.filter((a) => a.profesorId !== id));

  const handleAutoAsignar = () => {
    const next = autoAsignar({ profesores, materias, asignacionesExistentes: asignaciones });
    setAsignaciones(next);
  };

  const resetAll = () => {
    if (!confirm("¿Reiniciar todo a valores de ejemplo?")) return;
    setProfesores(seed.profesores);
    setMaterias(seed.materias);
    setAsignaciones([]);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto p-6">
        <header className="mb-6 flex items-center justify-between">
          <motion.h1 initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="text-2xl font-bold">
            SIS DE ALUMNOS · Planificador de Materias
          </motion.h1>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => exportCSV(asignaciones)} title="Exportar CSV"><Download className="h-4 w-4 mr-2"/>Exportar</Button>
            <Button variant="outline" onClick={resetAll} title="Restablecer"><RefreshCcw className="h-4 w-4 mr-2"/>Reset</Button>
            <Button variant="outline" onClick={onLogout}><Users className="h-4 w-4 mr-2"/>Salir</Button>
          </div>
        </header>

        <Tabs defaultValue="admin" className="w-full">
          <TabsList className="grid grid-cols-3 mb-4">
            <TabsTrigger value="admin" className="flex items-center gap-2"><Users className="h-4 w-4"/> Admin</TabsTrigger>
            <TabsTrigger value="materias" className="flex items-center gap-2"><BookOpen className="h-4 w-4"/> Materias</TabsTrigger>
            <TabsTrigger value="agenda" className="flex items-center gap-2"><Calendar className="h-4 w-4"/> Agenda</TabsTrigger>
          </TabsList>

          {/* ADMIN PROFESORES */}
          <TabsContent value="admin">
            <div className="grid md:grid-cols-2 gap-6">
              <Card className="shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5"/> Profesores</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ProfesorForm
                    onSave={(p) => upsertProfesor(p)}
                    materiasDisponibles={[...new Set(["Matemática", "Física", "Química", "Programación", ...materias.map(m=>m.nombre)])]}
                  />
                  <div className="space-y-3">
                    {profesores.map((p) => (
                      <div key={p.id} className="border rounded-xl p-3">
                        <div className="flex items-center justify-between">
                          <div className="space-y-1">
                            <div className="font-semibold">{p.nombre} {p.activo ? <Badge className="ml-2">Activo</Badge> : <Badge variant="secondary" className="ml-2">Inactivo</Badge>}</div>
                            <div className="text-sm opacity-70 flex flex-wrap gap-2 items-center">
                              <span className="flex items-center gap-1"><DollarSign className="h-4 w-4"/> {p.tarifa.toLocaleString("es-AR")} /h</span>
                              <span className="flex items-center gap-1"><BookOpen className="h-4 w-4"/> {p.materiasHabilitadas.join(", ")}</span>
                              <span className="flex items-center gap-1"><Clock className="h-4 w-4"/> {p.disponibilidad.length} hs</span>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <Button variant="secondary" onClick={() => upsertProfesor({ ...p, activo: !p.activo })}>{p.activo ? "Desactivar" : "Activar"}</Button>
                            <Button variant="destructive" onClick={() => { if(confirm("Eliminar profesor?")) { clearAsignacionesProfesor(p.id); removeProfesor(p.id);} }}><Trash2 className="h-4 w-4"/></Button>
                          </div>
                        </div>
                        {p.notas && <div className="text-sm mt-2 opacity-70">{p.notas}</div>}
                        <div className="mt-3">
                          <small className="opacity-70">Disponibilidad:</small>
                          <div className="mt-2 grid grid-cols-6 gap-1">
                            {DAYS.map((d, di) => (
                              <div key={d} className="text-xs">
                                <div className="font-medium mb-1">{d.slice(0,3)}</div>
                                <div className="flex flex-wrap gap-1">
                                  {HOURS.map((h) => {
                                    const id = slotId(di, h);
                                    const on = p.disponibilidad.includes(id);
                                    return (
                                      <span key={id} className={`px-1 py-0.5 rounded border ${on ? "bg-primary/20" : "opacity-30"}`}>{pad(h)}</span>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Wand2 className="h-5 w-5"/> Auto-asignación</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-medium">Modo de optimización</div>
                      <div className="text-sm opacity-70">Minimizar costo por hora (prioriza docentes más económicos).</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Label htmlFor="balanceo">Balancear carga</Label>
                      <Switch id="balanceo" checked={autoBalancearCostos} onCheckedChange={setAutoBalancearCostos} />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={handleAutoAsignar}><Wand2 className="h-4 w-4 mr-2"/> Auto-asignar</Button>
                    <Button variant="secondary" onClick={() => setAsignaciones([])}><Trash2 className="h-4 w-4 mr-2"/> Limpiar asignaciones</Button>
                  </div>

                  <div className="border rounded-xl p-3">
                    <SectionTitle icon={DollarSign} title="Resumen de costos" subtitle="Por semana" />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                      <div className="rounded-xl border p-3">
                        <div className="text-sm opacity-70">Total semanal</div>
                        <div className="text-2xl font-bold">${costos.total.toLocaleString("es-AR")}</div>
                      </div>
                      <div className="rounded-xl border p-3">
                        <div className="text-sm opacity-70 mb-2">Por docente</div>
                        <div className="space-y-1 max-h-40 overflow-auto pr-1">
                          {Object.entries(costos.porDocente).map(([k,v]) => (
                            <div key={k} className="flex justify-between text-sm"><span>{k}</span><span>${v.toLocaleString("es-AR")}</span></div>
                          ))}
                          {Object.keys(costos.porDocente).length===0 && <div className="text-sm opacity-60">—</div>}
                        </div>
                      </div>
                      <div className="rounded-xl border p-3">
                        <div className="text-sm opacity-70 mb-2">Por materia</div>
                        <div className="space-y-1 max-h-40 overflow-auto pr-1">
                          {Object.entries(costos.porMateria).map(([k,v]) => (
                            <div key={k} className="flex justify-between text-sm"><span>{k}</span><span>${v.toLocaleString("es-AR")}</span></div>
                          ))}
                          {Object.keys(costos.porMateria).length===0 && <div className="text-sm opacity-60">—</div>}
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* MATERIAS */}
          <TabsContent value="materias">
            <div className="grid md:grid-cols-2 gap-6">
              <Card className="shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5"/> Materias</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <MateriaForm onSave={(m)=> upsertMateria(m)} />
                  <div className="space-y-3">
                    {materias.map((m)=> (
                      <div key={m.id} className="border rounded-xl p-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-semibold">{m.nombre}</div>
                            <div className="text-sm opacity-70">{m.horasSemanales} hs/sem • {m.notas || "Sin notas"}</div>
                          </div>
                          <div className="flex gap-2">
                            <Button variant="secondary" onClick={() => clearAsignacionesMateria(m.nombre)}>Quitar asignaciones</Button>
                            <Button variant="destructive" onClick={() => { if(confirm("Eliminar materia?")) { clearAsignacionesMateria(m.nombre); removeMateria(m.id);} }}><Trash2 className="h-4 w-4"/></Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5"/> Asignaciones manuales</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <AsignacionManual
                    profesores={profesores}
                    materias={materias}
                    onAdd={(a)=> setAsignaciones(prev => [...prev, a])}
                  />
                  <div className="space-y-2">
                    {asignaciones.map((a) => (
                      <div key={a.id} className="flex items-center justify-between border rounded-xl p-2 text-sm">
                        <span>{a.materia} • {a.profesor} • {(() => { const [di, hr] = a.slotId.split("-"); return `${DAYS[Number(di)]} ${hr}`; })()} • ${a.tarifa.toLocaleString("es-AR")}/h</span>
                        <Button size="sm" variant="destructive" onClick={() => setAsignaciones(prev => prev.filter(x=>x.id!==a.id))}><Trash2 className="h-4 w-4"/></Button>
                      </div>
                    ))}
                    {asignaciones.length===0 && <div className="text-sm opacity-60">Aún no hay asignaciones.</div>}
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* AGENDA / CALENDARIO */}
          <TabsContent value="agenda">
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Calendar className="h-5 w-5"/> Agenda semanal</CardTitle>
              </CardHeader>
              <CardContent>
                <AgendaGrid asignaciones={asignaciones} onRemove={(id)=> setAsignaciones(prev=> prev.filter(a=>a.id!==id))} />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <footer className="mt-8 text-xs opacity-60">
          Prototipo local. Los datos se guardan en tu navegador (localStorage). Diseño con Tailwind + shadcn/ui.
        </footer>
      </div>
    </div>
  );
}

// Formularios --------------------------------------------------------------
function ProfesorForm({ onSave, materiasDisponibles }) {
  const [nombre, setNombre] = useState("");
  const [tarifa, setTarifa] = useState(6000);
  const [materiasHabilitadas, setMateriasHabilitadas] = useState([]);
  const [disponibilidad, setDisponibilidad] = useState([]);
  const [notas, setNotas] = useState("");

  const submit = () => {
    if (!nombre.trim()) return alert("Ingresá un nombre");
    onSave({ id: crypto.randomUUID(), nombre, tarifa: Number(tarifa), materiasHabilitadas, disponibilidad, activo: true, notas });
    setNombre(""); setTarifa(6000); setMateriasHabilitadas([]); setDisponibilidad([]); setNotas("");
  };

  return (
    <div className="border rounded-xl p-3 space-y-3">
      <SectionTitle icon={Users} title="Nuevo profesor" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <Label>Nombre</Label>
          <Input value={nombre} onChange={(e)=> setNombre(e.target.value)} placeholder="Ej: Laura Gómez" />
        </div>
        <div>
          <Label>Tarifa por hora ($)</Label>
          <Input type="number" value={tarifa} onChange={(e)=> setTarifa(e.target.value)} min={0} />
        </div>
        <div className="md:col-span-2">
          <Label>Materias habilitadas</Label>
          <div className="mt-2"><ChipsMulti options={materiasDisponibles} values={materiasHabilitadas} onChange={setMateriasHabilitadas} /></div>
        </div>
        <div className="md:col-span-2">
          <Label>Disponibilidad semanal (click para togglear)</Label>
          <div className="mt-2"><AvailabilityPicker value={disponibilidad} onChange={setDisponibilidad} /></div>
        </div>
        <div className="md:col-span-2">
          <Label>Notas</Label>
          <Textarea value={notas} onChange={(e)=> setNotas(e.target.value)} placeholder="Preferencias, restricciones, etc." />
        </div>
      </div>
      <div className="flex justify-end">
        <Button onClick={submit}><Plus className="h-4 w-4 mr-2"/>Agregar profesor</Button>
      </div>
    </div>
  );
}

function MateriaForm({ onSave }) {
  const [nombre, setNombre] = useState("");
  const [horasSemanales, setHorasSemanales] = useState(2);
  const [notas, setNotas] = useState("");

  const submit = () => {
    if (!nombre.trim()) return alert("Ingresá un nombre de materia");
    if (horasSemanales <= 0) return alert("Horas semanales debe ser > 0");
    onSave({ id: crypto.randomUUID(), nombre, horasSemanales: Number(horasSemanales), notas });
    setNombre(""); setHorasSemanales(2); setNotas("");
  };

  return (
    <div className="border rounded-xl p-3 space-y-3">
      <SectionTitle icon={BookOpen} title="Nueva materia" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <Label>Nombre</Label>
          <Input value={nombre} onChange={(e)=> setNombre(e.target.value)} placeholder="Ej: Matemática" />
        </div>
        <div>
          <Label>Horas semanales</Label>
          <Input type="number" min={1} value={horasSemanales} onChange={(e)=> setHorasSemanales(e.target.value)} />
        </div>
        <div className="md:col-span-2">
          <Label>Notas</Label>
          <Textarea value={notas} onChange={(e)=> setNotas(e.target.value)} placeholder="Curso, comisión, etc." />
        </div>
      </div>
      <div className="flex justify-end">
        <Button onClick={submit}><Plus className="h-4 w-4 mr-2"/>Agregar materia</Button>
      </div>
    </div>
  );
}

function AsignacionManual({ profesores, materias, onAdd }) {
  const [materia, setMateria] = useState(materias[0]?.nombre || "");
  const [profesorId, setProfesorId] = useState(profesores[0]?.id || "");
  const [dia, setDia] = useState(0);
  const [hora, setHora] = useState(8);

  useEffect(()=>{
    if (materias.length && !materia) setMateria(materias[0].nombre);
    if (profesores.length && !profesorId) setProfesorId(profesores[0].id);
  }, [materias, profesores]);

  const submit = () => {
    const profesor = profesores.find((p)=> p.id === profesorId);
    if (!profesor) return alert("Seleccioná un profesor");
    const sl = slotId(dia, Number(hora));
    if (!profesor.disponibilidad.includes(sl)) return alert("El profesor no está disponible en ese horario");
    if (!profesor.materiasHabilitadas.includes(materia)) return alert("El profesor no está habilitado para esa materia");
    onAdd({ id: crypto.randomUUID(), materia, profesorId: profesor.id, profesor: profesor.nombre, slotId: sl, tarifa: profesor.tarifa });
  };

  return (
    <div className="border rounded-xl p-3 space-y-3">
      <SectionTitle icon={Calendar} title="Nueva asignación manual" />
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div>
          <Label>Materia</Label>
          <select className="w-full border rounded-md h-10 px-2" value={materia} onChange={(e)=> setMateria(e.target.value)}>
            {materias.map((m)=> <option key={m.id} value={m.nombre}>{m.nombre}</option>)}
          </select>
        </div>
        <div>
          <Label>Profesor</Label>
          <select className="w-full border rounded-md h-10 px-2" value={profesorId} onChange={(e)=> setProfesorId(e.target.value)}>
            {profesores.map((p)=> <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </div>
        <div>
          <Label>Día</Label>
          <select className="w-full border rounded-md h-10 px-2" value={dia} onChange={(e)=> setDia(Number(e.target.value))}>
            {DAYS.map((d, i)=> <option key={d} value={i}>{d}</option>)}
          </select>
        </div>
        <div>
          <Label>Hora</Label>
          <select className="w-full border rounded-md h-10 px-2" value={hora} onChange={(e)=> setHora(Number(e.target.value))}>
            {HOURS.map((h)=> <option key={h} value={h}>{pad(h)}:00</option>)}
          </select>
        </div>
      </div>
      <div className="flex justify-end">
        <Button onClick={submit}><Save className="h-4 w-4 mr-2"/>Agregar asignación</Button>
      </div>
    </div>
  );
}

function colorFor(text) {
  // hash a HSL
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = text.charCodeAt(i) + ((hash << 5) - hash);
  const h = Math.abs(hash) % 360;
  return `hsl(${h} 70% 40%)`;
}

function AgendaGrid({ asignaciones, onRemove }) {
  const cellMap = new Map();
  asignaciones.forEach((a) => {
    const [di, hr] = a.slotId.split("-");
    const key = `${di}-${hr}`;
    if (!cellMap.has(key)) cellMap.set(key, []);
    cellMap.get(key).push(a);
  });

  return (
    <div className="border rounded-2xl overflow-hidden">
      <div className="grid" style={{ gridTemplateColumns: `120px repeat(${HOURS.length}, minmax(80px, 1fr))` }}>
        <div className="bg-muted p-2 text-sm font-medium">Día / Hora</div>
        {HOURS.map((h) => (
          <div key={h} className="bg-muted p-2 text-xs text-center">{pad(h)}:00</div>
        ))}
        {DAYS.map((day, di) => (
          <React.Fragment key={day}>
            <div className="bg-muted/50 p-2 text-sm font-medium flex items-center">{day}</div>
            {HOURS.map((h) => {
              const key = `${di}-${pad(h)}:00`;
              const items = cellMap.get(key) || [];
              return (
                <div key={key} className="min-h-[72px] border-l border-b p-1">
                  {items.map((a) => (
                    <div key={a.id} className="text-[11px] rounded-md px-2 py-1 mb-1 text-white" style={{ background: colorFor(a.materia) }}>
                      <div className="flex justify-between items-center gap-2">
                        <div>
                          <div className="font-semibold leading-4">{a.materia}</div>
                          <div className="opacity-80 leading-4">{a.profesor}</div>
                        </div>
                        <button className="opacity-80 hover:opacity-100" title="Quitar" onClick={() => onRemove(a.id)}>
                          <Trash2 className="h-3.5 w-3.5"/>
                        </button>
                      </div>
                      <div className="opacity-80 mt-0.5">${a.tarifa.toLocaleString("es-AR")}/h</div>
                    </div>
                  ))}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}