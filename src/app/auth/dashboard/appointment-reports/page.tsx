'use client';

import { useEffect, useState } from "react";
import { db } from "@/config/firebaseConfig";
import { collection, getDocs } from "firebase/firestore";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { 
  BarChart3, 
  Calendar, 
  Filter, 
  ArrowLeft,
  FileText,
  FileSpreadsheet,
  RefreshCw,
  AlertCircle
} from "lucide-react";
import Link from "next/link";
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from "date-fns";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";

interface Appointment {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  hospitalName: string;
  hospitalID: string;
  app_date: string;
  app_time: string;
  address: string;
  description: string;
  formattedDate: string;
  paymentStatus: 'Paid' | 'Pending' | 'Cancelled';
}

interface Hospital {
  id: string;
  name: string;
  address: string;
}

interface ReportFilters {
  period: 'daily' | 'weekly' | 'monthly' | 'custom';
  hospital: string;
  startDate: string;
  endDate: string;
}

export default function AppointmentReports() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [filteredAppointments, setFilteredAppointments] = useState<Appointment[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<ReportFilters>({
    period: 'daily',
    hospital: 'all',
    startDate: format(new Date(), "yyyy-MM-dd"),
    endDate: format(new Date(), "yyyy-MM-dd")
  });

  const fetchAppointments = async () => {
    setLoading(true);
    setError(null);
    try {
      console.log("🔄 Starting to fetch appointments from Firestore...");
      
      const appointmentsRef = collection(db, "appointments");
      console.log("📁 Firestore collection reference created");
      
      const snapshot = await getDocs(appointmentsRef);
      console.log("✅ Firestore query completed, snapshot:", snapshot);
      
      if (snapshot.empty) {
        console.log("📭 No appointments found in database");
        setAppointments([]);
        setFilteredAppointments([]);
        return;
      }

      console.log(`📊 Found ${snapshot.docs.length} appointment documents`);
      
      const data: Appointment[] = [];
      
      snapshot.docs.forEach((doc, index) => {
        try {
          const docData = doc.data();
          console.log(`📄 Processing document ${index + 1}:`, { id: doc.id, data: docData });
          
          // Validate required fields
          if (!docData.fullName && !docData.hospitalName) {
            console.warn(`⚠️ Document ${doc.id} missing required fields`, docData);
          }
          
          let paymentStatus: 'Paid' | 'Pending' | 'Cancelled' = 'Pending';
          
          // Check for paymentStatus field first
          if (docData.paymentStatus) {
            const status = String(docData.paymentStatus).trim();
            if (status.toLowerCase() === 'paid') paymentStatus = 'Paid';
            else if (status.toLowerCase() === 'cancelled') paymentStatus = 'Cancelled';
          } 
          // Fallback to check the old 'status' field for backward compatibility
          else if (docData.status) {
            const status = String(docData.status).trim();
            if (status.toLowerCase() === 'confirmed' || status.toLowerCase() === 'completed' || status.toLowerCase() === 'paid') {
              paymentStatus = 'Paid';
            } else if (status.toLowerCase() === 'cancelled') {
              paymentStatus = 'Cancelled';
            }
          }
          
          // Handle date formatting safely
          let formattedDate = "No date";
          let appDate = docData.app_date || "";
          
          try {
            if (docData.app_date) {
              const date = new Date(docData.app_date);
              if (!isNaN(date.getTime())) {
                formattedDate = format(date, "PPP");
              } else {
                console.warn(`📅 Invalid date format in document ${doc.id}:`, docData.app_date);
              }
            }
          } catch (dateError) {
            console.warn(`📅 Error formatting date for appointment ${doc.id}:`, dateError);
          }
          
          const appointment: Appointment = {
            id: doc.id,
            fullName: docData.fullName || "Unknown Patient",
            email: docData.email || "",
            phoneNumber: docData.phoneNumber || "",
            hospitalName: docData.hospitalName || "Unknown Hospital",
            hospitalID: docData.hospitalID || "",
            app_date: appDate,
            app_time: docData.app_time || "",
            address: docData.address || "",
            description: docData.description || "",
            formattedDate: formattedDate,
            paymentStatus: paymentStatus
          };
          
          data.push(appointment);
          console.log(`✅ Processed appointment ${index + 1}:`, appointment);
          
        } catch (docError) {
          console.error(`❌ Error processing document ${doc.id}:`, docError);
        }
      });
      
      console.log("🎉 All appointments processed. Total:", data.length);
      console.log("Sample appointments:", data.slice(0, 3)); // Log first 3 for debugging
      
      setAppointments(data);
      applyFilters(data, filters);
      
    } catch (error) {
      console.error("💥 Error fetching appointments:", error);
      setError(`Failed to load appointments: ${error instanceof Error ? error.message : 'Unknown error'}`);
      setAppointments([]);
      setFilteredAppointments([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchHospitals = async () => {
    try {
      console.log("🔄 Fetching hospitals...");
      const snapshot = await getDocs(collection(db, "hospitals"));
      const data = snapshot.docs.map((doc) => ({
        id: doc.id,
        name: doc.data().name || "",
        address: doc.data().address || ""
      }));
      console.log(`✅ Fetched ${data.length} hospitals`);
      setHospitals(data);
    } catch (error) {
      console.error("Error fetching hospitals:", error);
    }
  };

  const applyFilters = (data: Appointment[], filterSettings: ReportFilters) => {
    console.log("🔍 Applying filters:", filterSettings);
    
    let filtered = [...data];
    const originalCount = filtered.length;
    
    // Filter by hospital
    if (filterSettings.hospital !== 'all') {
      filtered = filtered.filter(appt => {
        const matches = appt.hospitalID === filterSettings.hospital;
        if (!matches) {
          console.log(`🏥 Filtered out appointment - Hospital mismatch: ${appt.hospitalID} vs ${filterSettings.hospital}`);
        }
        return matches;
      });
      console.log(`🏥 After hospital filter: ${filtered.length} appointments (was ${originalCount})`);
    }
    
    // Filter by date range based on period
    let startDate: Date;
    let endDate: Date;
    
    const baseDate = new Date(filterSettings.startDate);
    
    switch (filterSettings.period) {
      case 'daily':
        startDate = new Date(baseDate);
        endDate = new Date(baseDate);
        break;
      case 'weekly':
        startDate = startOfWeek(baseDate);
        endDate = endOfWeek(baseDate);
        break;
      case 'monthly':
        startDate = startOfMonth(baseDate);
        endDate = endOfMonth(baseDate);
        break;
      case 'custom':
        startDate = new Date(filterSettings.startDate);
        endDate = new Date(filterSettings.endDate);
        break;
      default:
        startDate = new Date(baseDate);
        endDate = new Date(baseDate);
    }
    
    // Set time components for proper date comparison
    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(23, 59, 59, 999);
    
    console.log("📅 Date range for filtering:", { 
      start: startDate.toISOString(), 
      end: endDate.toISOString(),
      period: filterSettings.period
    });
    
    const beforeDateFilter = filtered.length;
    
    filtered = filtered.filter(appt => {
      if (!appt.app_date) {
        console.log(`❌ Appointment ${appt.id} has no date - filtering out`);
        return false;
      }
      
      try {
        const apptDate = new Date(appt.app_date);
        
        if (isNaN(apptDate.getTime())) {
          console.log(`❌ Appointment ${appt.id} has invalid date: ${appt.app_date}`);
          return false;
        }
        
        // Normalize appointment date to start of day for comparison
        const normalizedApptDate = new Date(apptDate);
        normalizedApptDate.setHours(0, 0, 0, 0);
        
        const isInRange = normalizedApptDate >= startDate && normalizedApptDate <= endDate;
        
        if (!isInRange) {
          console.log(`📅 Appointment ${appt.id} with date ${appt.app_date} is outside range`);
        }
        
        return isInRange;
      } catch (error) {
        console.error(`❌ Error parsing appointment date for ${appt.id}:`, appt.app_date, error);
        return false;
      }
    });
    
    console.log(`✅ Final filtered appointments: ${filtered.length} (was ${beforeDateFilter} before date filter)`);
    setFilteredAppointments(filtered);
  };

  const handleFilterChange = (key: keyof ReportFilters, value: string) => {
    console.log(`🔄 Filter change: ${key} = ${value}`);
    
    const newFilters = { ...filters, [key]: value };
    
    // Set default dates when period changes
    if (key === 'period') {
      const today = new Date();
      
      switch (value) {
        case 'daily':
          newFilters.startDate = format(today, "yyyy-MM-dd");
          newFilters.endDate = format(today, "yyyy-MM-dd");
          break;
        case 'weekly':
          newFilters.startDate = format(startOfWeek(today), "yyyy-MM-dd");
          newFilters.endDate = format(endOfWeek(today), "yyyy-MM-dd");
          break;
        case 'monthly':
          newFilters.startDate = format(startOfMonth(today), "yyyy-MM-dd");
          newFilters.endDate = format(endOfMonth(today), "yyyy-MM-dd");
          break;
        case 'custom':
          // Keep existing dates or set to a reasonable range
          if (filters.period !== 'custom') {
            newFilters.startDate = format(new Date(today.getFullYear(), today.getMonth(), 1), "yyyy-MM-dd");
            newFilters.endDate = format(today, "yyyy-MM-dd");
          }
          break;
      }
    }
    
    setFilters(newFilters);
    applyFilters(appointments, newFilters);
  };

  const handleDateChange = (key: 'startDate' | 'endDate', value: string) => {
    console.log(`📅 Date change: ${key} = ${value}`);
    const newFilters = { ...filters, [key]: value };
    setFilters(newFilters);
    applyFilters(appointments, newFilters);
  };

  const generateStats = () => {
    const total = filteredAppointments.length;
    const paid = filteredAppointments.filter(appt => appt.paymentStatus === 'Paid').length;
    const pending = filteredAppointments.filter(appt => appt.paymentStatus === 'Pending').length;
    const cancelled = filteredAppointments.filter(appt => appt.paymentStatus === 'Cancelled').length;
    
    // Group by hospital
    const byHospital = filteredAppointments.reduce((acc, appt) => {
      acc[appt.hospitalName] = (acc[appt.hospitalName] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    // Group by date
    const byDate = filteredAppointments.reduce((acc, appt) => {
      const date = appt.app_date ? format(new Date(appt.app_date), "yyyy-MM-dd") : "Unknown";
      acc[date] = (acc[date] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    return {
      total,
      paid,
      pending,
      cancelled,
      byHospital,
      byDate
    };
  };

  const exportToPDF = () => {
    if (filteredAppointments.length === 0) {
      alert("No data to export");
      return;
    }

    const doc = new jsPDF();
    const stats = generateStats();
    
    // Title
    doc.setFontSize(18);
    doc.text("Appointment Report", 14, 15);
    
    // Filters info
    doc.setFontSize(10);
    doc.text(`Period: ${filters.period}`, 14, 25);
    doc.text(`Date Range: ${format(new Date(filters.startDate), "PPP")} - ${format(new Date(filters.endDate), "PPP")}`, 14, 32);
    if (filters.hospital !== 'all') {
      const hospital = hospitals.find(h => h.id === filters.hospital);
      doc.text(`Hospital: ${hospital?.name || 'Unknown'}`, 14, 39);
    }
    
    // Summary stats
    doc.setFontSize(12);
    doc.text("Summary Statistics", 14, 50);
    doc.text(`Total Appointments: ${stats.total}`, 14, 60);
    doc.text(`Paid: ${stats.paid}`, 14, 67);
    doc.text(`Pending: ${stats.pending}`, 14, 74);
    doc.text(`Cancelled: ${stats.cancelled}`, 14, 81);
    
    // Appointments table
    if (filteredAppointments.length > 0) {
      doc.text("Appointment Details", 14, 95);
      
      const tableData = filteredAppointments.map(appt => [
        appt.fullName,
        appt.hospitalName,
        format(new Date(appt.app_date), "yyyy-MM-dd"),
        appt.app_time,
        appt.paymentStatus
      ]);
      
      autoTable(doc, {
        startY: 100,
        head: [['Patient', 'Hospital', 'Date', 'Time', 'Status']],
        body: tableData,
        theme: 'grid',
        headStyles: { fillColor: [41, 128, 185] }
      });
    }
    
    doc.save(`appointment-report-${format(new Date(), "yyyy-MM-dd")}.pdf`);
  };

  const exportToExcel = () => {
    if (filteredAppointments.length === 0) {
      alert("No data to export");
      return;
    }

    const stats = generateStats();
    
    // Create main appointments worksheet
    const wsData = [
      ['Patient', 'Email', 'Phone', 'Hospital', 'Date', 'Time', 'Status', 'Address', 'Description']
    ];
    
    filteredAppointments.forEach(appt => {
      wsData.push([
        appt.fullName,
        appt.email,
        appt.phoneNumber,
        appt.hospitalName,
        appt.app_date ? format(new Date(appt.app_date), "yyyy-MM-dd") : "",
        appt.app_time,
        appt.paymentStatus,
        appt.address,
        appt.description
      ]);
    });
    
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    
    // Create summary worksheet
    const summaryData = [
      ['Appointment Report Summary'],
      [],
      ['Period', filters.period],
      ['Start Date', format(new Date(filters.startDate), "PPP")],
      ['End Date', format(new Date(filters.endDate), "PPP")],
      [],
      ['Total Appointments', stats.total],
      ['Paid', stats.paid],
      ['Pending', stats.pending],
      ['Cancelled', stats.cancelled],
      [],
      ['Appointments by Hospital']
    ];
    
    Object.entries(stats.byHospital).forEach(([hospital, count]) => {
      summaryData.push([hospital, count]);
    });
    
    summaryData.push([], ['Appointments by Date']);
    
    Object.entries(stats.byDate).forEach(([date, count]) => {
      summaryData.push([date, count]);
    });
    
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    
    // Create workbook
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");
    XLSX.utils.book_append_sheet(wb, ws, "Appointments");
    
    XLSX.writeFile(wb, `appointment-report-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
  };

  useEffect(() => {
    console.log("🚀 AppointmentReports component mounted");
    fetchAppointments();
    fetchHospitals();
  }, []);

  const handleRefresh = () => {
    console.log("🔄 Manual refresh triggered");
    fetchAppointments();
  };

  const stats = generateStats();

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center">
          <Link href="/auth/dashboard/appointments" className="mr-4">
            <Button variant="default">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          </Link>
          <h1 className="text-3xl font-bold text-gray-800">Appointment Reports</h1>
        </div>
        <Button onClick={handleRefresh} variant="default" disabled={loading} className="flex items-center gap-2">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Data
        </Button>
      </div>

      {/* Error Display */}
      {error && (
        <Card className="bg-red-50 border-red-200 mb-6">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <AlertCircle className="h-5 w-5 text-red-600 mr-2" />
                <p className="text-red-800">{error}</p>
              </div>
              <Button onClick={fetchAppointments} variant="default" disabled={loading}>
                Retry
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Debug Info */}
      <Card className="bg-blue-50 border-blue-200 mb-6">
        <CardContent className="p-4">
          <div className="flex justify-between items-center">
            <div>
              <p className="text-sm font-medium text-blue-800">Database Status</p>
              <p className="text-sm text-blue-600">
                Total appointments: {appointments.length} | Filtered: {filteredAppointments.length}
              </p>
            </div>
            <Badge variant={appointments.length > 0 ? "default" : "destructive"}>
              {appointments.length > 0 ? "Data Loaded" : "No Data"}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Filters Section */}
      <Card className="mb-6">
        <CardContent className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center">
              <Filter className="h-5 w-5 mr-2 text-gray-600" />
              <h2 className="text-xl font-semibold text-gray-800">Report Filters</h2>
            </div>
            <Badge variant="secondary">
              Showing {filteredAppointments.length} of {appointments.length} appointments
            </Badge>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Report Period</label>
              <Select 
                onValueChange={(value) => handleFilterChange('period', value)}
                value={filters.period}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select period" />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {filters.period === 'custom' ? 'Start Date' : 'Date'}
              </label>
              <Input
                type="date"
                value={filters.startDate}
                onChange={(e) => handleDateChange('startDate', e.target.value)}
              />
            </div>
            
            {filters.period === 'custom' && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">End Date</label>
                <Input
                  type="date"
                  value={filters.endDate}
                  onChange={(e) => handleDateChange('endDate', e.target.value)}
                />
              </div>
            )}
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Hospital</label>
              <Select 
                onValueChange={(value) => handleFilterChange('hospital', value)}
                value={filters.hospital}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All hospitals" />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  <SelectItem value="all">All Hospitals</SelectItem>
                  {hospitals.map((hospital) => (
                    <SelectItem key={hospital.id} value={hospital.id}>
                      {hospital.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Current Filter Info */}
          <div className="mt-4 p-3 bg-blue-50 rounded-md">
            <p className="text-sm text-blue-800">
              <strong>Current Filter:</strong> {filters.period} report for {
                filters.period === 'custom' 
                  ? `${format(new Date(filters.startDate), "MMM dd, yyyy")} to ${format(new Date(filters.endDate), "MMM dd, yyyy")}`
                  : format(new Date(filters.startDate), "MMM dd, yyyy")
              }
              {filters.hospital !== 'all' && 
                ` at ${hospitals.find(h => h.id === filters.hospital)?.name || 'selected hospital'}`
              }
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Rest of the component remains the same */}
      {/* ... (Summary Statistics, Export Buttons, Detailed Report sections) */}
      
      {/* Summary Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card className="bg-blue-50 border-blue-200">
          <CardContent className="p-4 flex items-center">
            <div className="bg-blue-100 p-3 rounded-full mr-4">
              <Calendar className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <p className="text-sm font-medium text-blue-800">Total Appointments</p>
              <p className="text-2xl font-bold text-blue-900">{stats.total}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-green-50 border-green-200">
          <CardContent className="p-4 flex items-center">
            <div className="bg-green-100 p-3 rounded-full mr-4">
              <BarChart3 className="h-6 w-6 text-green-600" />
            </div>
            <div>
              <p className="text-sm font-medium text-green-800">Paid</p>
              <p className="text-2xl font-bold text-green-900">{stats.paid}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-yellow-50 border-yellow-200">
          <CardContent className="p-4 flex items-center">
            <div className="bg-yellow-100 p-3 rounded-full mr-4">
              <BarChart3 className="h-6 w-6 text-yellow-600" />
            </div>
            <div>
              <p className="text-sm font-medium text-yellow-800">Pending</p>
              <p className="text-2xl font-bold text-yellow-900">{stats.pending}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-red-50 border-red-200">
          <CardContent className="p-4 flex items-center">
            <div className="bg-red-100 p-3 rounded-full mr-4">
              <BarChart3 className="h-6 w-6 text-red-600" />
            </div>
            <div>
              <p className="text-sm font-medium text-red-800">Cancelled</p>
              <p className="text-2xl font-bold text-red-900">{stats.cancelled}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Export Buttons */}
      <div className="flex gap-4 mb-6">
        <Button onClick={exportToPDF} className="bg-red-600 hover:bg-red-700" disabled={filteredAppointments.length === 0}>
          <FileText className="h-4 w-4 mr-2" />
          Export to PDF
        </Button>
        <Button onClick={exportToExcel} className="bg-green-600 hover:bg-green-700" disabled={filteredAppointments.length === 0}>
          <FileSpreadsheet className="h-4 w-4 mr-2" />
          Export to Excel
        </Button>
      </div>

      {/* Detailed Report */}
      <Card>
        <CardContent className="p-6">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-semibold text-gray-800">Appointment Details</h2>
            <Badge variant="secondary">
              {filteredAppointments.length} records
            </Badge>
          </div>
          
          {loading ? (
            <div className="flex justify-center items-center h-32">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-blue-500"></div>
              <span className="ml-3">Loading appointments...</span>
            </div>
          ) : filteredAppointments.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              {appointments.length === 0 ? (
                <div>
                  <p className="text-lg mb-2">No appointments found in the system</p>
                  <p className="text-sm mb-4">Make sure you have appointments in your Firestore database.</p>
                  <Button onClick={handleRefresh} variant="default">
                    Check Again
                  </Button>
                </div>
              ) : (
                <div>
                  <p>No appointments match the current filters</p>
                  <Button 
                    variant="default" 
                    onClick={() => {
                      setFilters({
                        period: 'daily',
                        hospital: 'all',
                        startDate: format(new Date(), "yyyy-MM-dd"),
                        endDate: format(new Date(), "yyyy-MM-dd")
                      });
                      setFilteredAppointments(appointments);
                    }}
                    className="mt-2"
                  >
                    Clear All Filters
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Patient
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Hospital
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Date & Time
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {filteredAppointments.map((appointment) => (
                    <tr key={appointment.id}>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-medium text-gray-900">{appointment.fullName}</div>
                        <div className="text-sm text-gray-500">{appointment.phoneNumber}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900">{appointment.hospitalName}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900">
                          {appointment.app_date ? format(new Date(appointment.app_date), "PPP") : "No date"}
                        </div>
                        <div className="text-sm text-gray-500">{appointment.app_time}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {appointment.paymentStatus === 'Paid' && (
                          <Badge className="bg-green-100 text-green-800">Paid</Badge>
                        )}
                        {appointment.paymentStatus === 'Pending' && (
                          <Badge variant="secondary">Pending</Badge>
                        )}
                        {appointment.paymentStatus === 'Cancelled' && (
                          <Badge variant="destructive">Cancelled</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}