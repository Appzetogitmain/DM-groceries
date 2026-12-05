import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Home, Briefcase, MapPin, Trash2, Edit2, ChevronLeft, Crosshair } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { customerApi } from '../services/customerApi';
import { useLocation } from '../context/LocationContext';
import MapPicker from '../../../shared/components/MapPicker';
import { useJsApiLoader } from "@react-google-maps/api";
import { useTranslation } from "react-i18next";
import { translateAddressLabel, localizeAddressText } from "../i18n/format";

const libraries = ["places"];

const ADDRESS_COMPONENT_PRIORITY = {
    locality: [
        "sublocality_level_1",
        "sublocality",
        "neighborhood",
        "locality",
        "administrative_area_level_3",
    ],
    city: [
        "locality",
        "administrative_area_level_3",
        "administrative_area_level_2",
    ],
    state: ["administrative_area_level_1"],
    pincode: ["postal_code"],
};

const getAddressComponent = (components = [], types = []) => {
    const match = components.find((component) =>
        types.some((type) => component.types?.includes(type)),
    );
    return match?.long_name || "";
};

const extractAddressDetails = (result) => {
    const components = result?.address_components || [];
    const locality = getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.locality) || "";
    const city = getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.city) || "";
    const state = getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.state) || "";
    const pincode = getAddressComponent(components, ADDRESS_COMPONENT_PRIORITY.pincode) || "";

    return { locality, city, state, pincode };
};

const cleanPhoneNumber = (val) => {
    if (!val) return '';
    let digits = String(val).replace(/\D/g, '');
    if (digits.startsWith('91') && digits.length > 10) {
        digits = digits.substring(2);
    } else if (digits.startsWith('0') && digits.length > 10) {
        digits = digits.substring(1);
    }
    return digits.slice(0, 10);
};

const PlacesAutocompleteInput = ({ isLoaded, value, onChange, onPlaceSelected, id, placeholder, maxLength }) => {
    const inputRef = useRef(null);
    const autocompleteInstance = useRef(null);

    useEffect(() => {
        if (!isLoaded || !inputRef.current || !window.google) return;
        
        autocompleteInstance.current = new window.google.maps.places.Autocomplete(inputRef.current, {
            componentRestrictions: { country: "IN" },
            fields: ["geometry", "formatted_address", "address_components", "name"],
        });
        
        const listener = autocompleteInstance.current.addListener("place_changed", () => {
            const place = autocompleteInstance.current.getPlace();
            if (place && place.geometry) {
                onPlaceSelected(place);
            }
        });

        // Fix for Radix UI Dialog blocking pointer events on pac-container
        const style = document.createElement('style');
        style.innerHTML = `.pac-container { pointer-events: auto !important; z-index: 99999 !important; }`;
        document.head.appendChild(style);

        return () => {
            if (window.google?.maps?.event) {
                window.google.maps.event.removeListener(listener);
            }
            if (autocompleteInstance.current) {
                window.google.maps.event.clearInstanceListeners(autocompleteInstance.current);
            }
            if (document.head.contains(style)) {
                document.head.removeChild(style);
            }
        };
    }, [isLoaded, onPlaceSelected]);

    return (
        <Input ref={inputRef} id={id} placeholder={placeholder} maxLength={maxLength} value={value} onChange={onChange} />
    );
};

const AddressesPage = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { refreshAddresses } = useLocation();

    const { isLoaded } = useJsApiLoader({
        id: "google-map-script",
        googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "",
        libraries,
    });
    const [addresses, setAddresses] = useState([]);
    const [rawAddresses, setRawAddresses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [profileName, setProfileName] = useState('');
    const [profilePhone, setProfilePhone] = useState('');

    const fetchAddresses = useCallback(async () => {
        try {
            const { data } = await customerApi.getProfile();
            const profile = data?.result ?? data?.data ?? data;
            const raw = Array.isArray(profile?.addresses) ? profile.addresses : [];
            setRawAddresses(raw);
            setProfileName(profile?.name ?? '');
            setProfilePhone(cleanPhoneNumber(profile?.phone));
            setAddresses(raw.map((addr, idx) => ({
                id: addr._id ?? idx,
                type: (addr.label || 'home').charAt(0).toUpperCase() + (addr.label || 'home').slice(1),
                name: profile?.name ?? '',
                address: addr.fullAddress || [addr.landmark, addr.city, addr.state, addr.pincode].filter(Boolean).join(', ') || '',
                city: addr.city,
                state: addr.state,
                pincode: addr.pincode,
                phone: cleanPhoneNumber(profile?.phone) || profile?.phone || '',
                isDefault: idx === 0
            })));
        } catch {
            setAddresses([]);
            setRawAddresses([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchAddresses();
    }, [fetchAddresses]);

    // Auto-open Add modal when navigated from LocationDrawer with ?add=1
    useEffect(() => {
        if (searchParams.get('add') === '1' && !loading) {
            setSearchParams({}, { replace: true });
            openAddModal();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, loading]);

    const [isAddOpen, setIsAddOpen] = useState(() => {
        return sessionStorage.getItem('addAddressModalOpen') === 'true';
    });
    const [isEditOpen, setIsEditOpen] = useState(false);
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [selectedAddress, setSelectedAddress] = useState(null);
    const [saving, setSaving] = useState(false);
    const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);
    const [mapPickerTarget, setMapPickerTarget] = useState(null);

    const [addForm, setAddForm] = useState(() => {
        const saved = sessionStorage.getItem('addAddressForm');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed && parsed.phone) {
                    parsed.phone = cleanPhoneNumber(parsed.phone);
                }
                return parsed;
            } catch (e) {}
        }
        return {
            type: 'home',
            name: '',
            phone: '',
            address: '',
            landmark: '',
            city: '',
            state: '',
            pincode: '',
            location: null
        };
    });

    useEffect(() => {
        sessionStorage.setItem('addAddressModalOpen', isAddOpen);
    }, [isAddOpen]);

    useEffect(() => {
        sessionStorage.setItem('addAddressForm', JSON.stringify(addForm));
    }, [addForm]);

    const handleAddPlaceChanged = useCallback((place) => {
        const details = extractAddressDetails(place);
        setAddForm(f => ({
            ...f,
            address: place.formatted_address || place.name || f.address,
            city: details.city || f.city,
            state: details.state || f.state,
            pincode: details.pincode || f.pincode,
            landmark: details.locality || f.landmark,
            location: { lat: place.geometry.location.lat(), lng: place.geometry.location.lng() }
        }));
    }, []);

    const handleEditPlaceChanged = useCallback((place) => {
        const details = extractAddressDetails(place);
        setEditForm(f => ({
            ...f,
            address: place.formatted_address || place.name || f.address,
            city: details.city || f.city,
            state: details.state || f.state,
            pincode: details.pincode || f.pincode,
            landmark: details.locality || f.landmark,
            location: { lat: place.geometry.location.lat(), lng: place.geometry.location.lng() }
        }));
    }, []);

    const handleDetectLocation = (isEdit = false) => {
        if (!navigator.geolocation) {
            toast.error(t('address.geoUnsupported'));
            return;
        }

        const toastId = toast.loading(t('address.detectingYourLocation'));

        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const { latitude, longitude } = position.coords;
                const setForm = isEdit ? setEditForm : setAddForm;

                if (!window.google?.maps?.Geocoder) {
                    toast.dismiss(toastId);
                    toast.error(t('address.mapsNotLoaded'));
                    return;
                }

                try {
                    const geocoder = new window.google.maps.Geocoder();
                    const response = await geocoder.geocode({ location: { lat: latitude, lng: longitude } });
                    
                    if (response.results && response.results.length > 0) {
                        // Find the most specific result that isn't just a plus code
                        const result = response.results.find(r => !r.types.includes('plus_code')) || response.results[0];
                        const details = extractAddressDetails(result);
                        
                        // Clean up the formatted address (remove ", India" from the end and any leading plus codes)
                        let cleanAddress = result.formatted_address.replace(/,\s*India$/, '');
                        cleanAddress = cleanAddress.replace(/^[A-Z0-9\+]{4,12}(?:,\s*)?/, '');
                        
                        setForm(f => ({
                            ...f,
                            address: cleanAddress,
                            city: details.city || f.city,
                            state: details.state || f.state,
                            pincode: details.pincode || f.pincode,
                            landmark: details.locality || f.landmark,
                            location: { lat: latitude, lng: longitude }
                        }));
                        toast.dismiss(toastId);
                        toast.success(t('address.locationDetected'));
                    } else {
                        toast.dismiss(toastId);
                        toast.error(t('address.fetchAddressFailed'));
                    }
                } catch (error) {
                    toast.dismiss(toastId);
                    toast.error(t('address.detectDetailsFailed'));
                }
            },
            (error) => {
                toast.dismiss(toastId);
                toast.error(t('address.enablePermissions'));
            },
            { enableHighAccuracy: true }
        );
    };

    const openAddModal = () => {
        setAddForm(f => ({
            ...f,
            name: f.name || profileName,
            phone: cleanPhoneNumber(f.phone || profilePhone || '')
        }));
        setIsAddOpen(true);
    };

    const handleCloseAddModal = () => {
        setIsAddOpen(false);
        sessionStorage.removeItem('addAddressForm');
        sessionStorage.removeItem('addAddressModalOpen');
        setAddForm({
            type: 'home',
            name: profileName,
            phone: cleanPhoneNumber(profilePhone) || '',
            address: '',
            landmark: '',
            city: '',
            state: '',
            pincode: '',
            location: null
        });
    };

    
    const validateAddressForm = (form) => {
        if (form.name && !/^[A-Za-z\s]+$/.test(form.name.trim())) {
            toast.error(t('address.validation.name'));
            return false;
        }
        const cleanedPhone = cleanPhoneNumber(form.phone);
        if (form.phone && !/^[6-9]\d{9}$/.test(cleanedPhone)) {
            toast.error(t('address.validation.phone'));
            return false;
        }
        if (!form.address?.trim()) {
            toast.error(t('address.validation.address'));
            return false;
        }
        if (form.landmark && !/^[A-Za-z0-9\s,\.\-]+$/.test(form.landmark.trim())) {
            toast.error(t('address.validation.landmark'));
            return false;
        }
        if (form.city && !/^[A-Za-z\s]+$/.test(form.city.trim())) {
            toast.error(t('address.validation.city'));
            return false;
        }
        if (form.state && !/^[A-Za-z\s]+$/.test(form.state.trim())) {
            toast.error(t('address.validation.state'));
            return false;
        }
        if (form.pincode && !/^\d{6}$/.test(form.pincode.trim())) {
            toast.error(t('address.validation.pincode'));
            return false;
        }
        return true;
    };

    const handleMapConfirm = (data) => {
        if (mapPickerTarget === 'add') {
            setAddForm(f => ({
                ...f,
                address: data.address || f.address,
                city: data.city || f.city,
                state: data.state || f.state,
                pincode: data.pincode || f.pincode,
                landmark: data.locality || f.landmark,
                location: { lat: data.lat, lng: data.lng }
            }));
        } else if (mapPickerTarget === 'edit') {
            setEditForm(f => ({
                ...f,
                address: data.address || f.address,
                city: data.city || f.city,
                state: data.state || f.state,
                pincode: data.pincode || f.pincode,
                landmark: data.locality || f.landmark,
                location: { lat: data.lat, lng: data.lng }
            }));
        }
    };

    const handleSaveNewAddress = async () => {
        if (!validateAddressForm(addForm)) return;
        const name = addForm.name?.trim();
        const address = addForm.address?.trim();
        const city = addForm.city?.trim();
        const landmark = addForm.landmark?.trim();
        const state = addForm.state?.trim();
        const pincode = addForm.pincode?.trim();
        const cleanedPhone = cleanPhoneNumber(addForm.phone);
        if (!address) {
            toast.error(t('address.validation.address'));
            return;
        }

        const isDuplicate = rawAddresses.some(addr => 
            addr.fullAddress?.toLowerCase().trim() === address.toLowerCase() &&
            (addr.label || 'home').toLowerCase() === addForm.type.toLowerCase()
        );

        if (isDuplicate) {
            toast.error(t('address.exists'));
            return;
        }

        const newAddr = {
            label: addForm.type.toLowerCase(),
            fullAddress: address,
            ...(landmark && { landmark }),
            ...(city && { city }),
            ...(state && { state }),
            ...(pincode && { pincode })
        };
        setSaving(true);
        try {
            // Best-effort: store coordinates + placeId so checkout can calculate distance-based delivery fees
            // without repeated Maps calls.
            try {
                const query = [address, landmark, city, state, pincode].filter(Boolean).join(', ');
                const geo = await customerApi.geocodeAddress(query);
                const loc = geo.data?.result?.location;
                if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
                    newAddr.location = { lat: loc.lat, lng: loc.lng };
                    if (geo.data?.result?.placeId) newAddr.placeId = geo.data.result.placeId;
                    if (geo.data?.result?.formattedAddress) newAddr.formattedAddress = geo.data.result.formattedAddress;
                }
            } catch (e) {
                toast.error(
                    e.response?.data?.message ||
                    t('checkout.coordsFailedInaccurate')
                );
            }

            await customerApi.updateProfile({
                ...(name && { name }),
                ...(cleanedPhone && { phone: cleanedPhone }),
                addresses: [...rawAddresses, newAddr]
            });
            toast.success(t('address.saved'));
            sessionStorage.removeItem('addAddressForm');
            sessionStorage.removeItem('addAddressModalOpen');
            setAddForm({
                type: 'home',
                name: profileName,
                phone: cleanPhoneNumber(profilePhone) || '',
                address: '',
                landmark: '',
                city: '',
                state: '',
                pincode: '',
                location: null
            });
            setIsAddOpen(false);
            setLoading(true);
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(err.response?.data?.message || t('address.saveFailed'));
        } finally {
            setSaving(false);
        }
    };

    const [editForm, setEditForm] = useState({
        type: 'home',
        name: '',
        phone: '',
        address: '',
        landmark: '',
        city: '',
        state: '',
        pincode: '',
            location: null
    });
    const [updating, setUpdating] = useState(false);

    const handleEdit = (addr) => {
        setSelectedAddress(addr);
        setEditForm({
            type: (addr.type || 'Home').toLowerCase(),
            name: addr.name ?? '',
            phone: cleanPhoneNumber(addr.phone || profilePhone || ''),
            address: addr.address ?? '',
            landmark: addr.landmark ?? '',
            city: addr.city ?? '',
            state: addr.state ?? '',
            pincode: addr.pincode ?? ''
        });
        setIsEditOpen(true);
    };

    const handleUpdateAddress = async () => {
        if (!selectedAddress) return;
        if (!validateAddressForm(editForm)) return;
        const address = editForm.address?.trim();
        const cleanedPhone = cleanPhoneNumber(editForm.phone);
        if (!address) {
            toast.error(t('address.validation.address'));
            return;
        }
        const idx = addresses.findIndex(a => (a.id === selectedAddress.id) || (a.address === selectedAddress.address && a.type === selectedAddress.type));
        if (idx < 0) {
            setIsEditOpen(false);
            return;
        }
        const updatedRaw = {
            ...(rawAddresses[idx] && typeof rawAddresses[idx] === 'object' ? rawAddresses[idx] : {}),
            label: editForm.type.toLowerCase(),
            fullAddress: address,
            ...(editForm.landmark?.trim() && { landmark: editForm.landmark.trim() }),
            ...(editForm.city?.trim() && { city: editForm.city.trim() }),
            ...(editForm.state?.trim() && { state: editForm.state.trim() }),
            ...(editForm.pincode?.trim() && { pincode: editForm.pincode.trim() })
        };

        // Best-effort: refresh coordinates + placeId whenever address fields change.
        try {
            const query = [
                editForm.address?.trim(),
                editForm.landmark?.trim(),
                editForm.city?.trim(),
                editForm.state?.trim(),
                editForm.pincode?.trim(),
            ].filter(Boolean).join(', ');
            const geo = await customerApi.geocodeAddress(query);
            const loc = geo.data?.result?.location;
            if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
                updatedRaw.location = { lat: loc.lat, lng: loc.lng };
                if (geo.data?.result?.placeId) updatedRaw.placeId = geo.data.result.placeId;
                if (geo.data?.result?.formattedAddress) updatedRaw.formattedAddress = geo.data.result.formattedAddress;
            }
        } catch (e) {
            toast.error(
                e.response?.data?.message ||
                t('checkout.coordsFailedInaccurate')
            );
        }

        const updatedAddresses = rawAddresses.map((raw, i) => (i === idx ? updatedRaw : raw));
        setUpdating(true);
        try {
            await customerApi.updateProfile({
                ...(editForm.name?.trim() && { name: editForm.name.trim() }),
                ...(cleanedPhone && { phone: cleanedPhone }),
                addresses: updatedAddresses
            });
            toast.success(t('address.updated'));
            setIsEditOpen(false);
            setSelectedAddress(null);
            setLoading(true);
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(err.response?.data?.message || t('address.updateFailed'));
        } finally {
            setUpdating(false);
        }
    };

    const handleDelete = (addr) => {
        setSelectedAddress(addr);
        setIsDeleteOpen(true);
    };

    const [deleting, setDeleting] = useState(false);

    const handleConfirmDelete = async () => {
        if (!selectedAddress) return;
        const idx = addresses.findIndex(a => (a.id === selectedAddress.id) || (a.address === selectedAddress.address && a.type === selectedAddress.type));
        if (idx < 0) {
            setIsDeleteOpen(false);
            return;
        }
        const updatedAddresses = rawAddresses.filter((_, i) => i !== idx);
        setDeleting(true);
        try {
            await customerApi.updateProfile({ addresses: updatedAddresses });
            toast.success(t('address.deleted'));
            setIsDeleteOpen(false);
            setSelectedAddress(null);
            setLoading(true);
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(err.response?.data?.message || t('address.deleteFailed'));
        } finally {
            setDeleting(false);
        }
    };

    const handleMakeDefault = async (addr) => {
        const idx = addresses.findIndex(a => (a.id === addr.id) || (a.address === addr.address && a.type === addr.type));
        if (idx <= 0) return; 

        const updatedAddresses = [...rawAddresses];
        const [moved] = updatedAddresses.splice(idx, 1);
        updatedAddresses.unshift(moved);

        setLoading(true);
        try {
            await customerApi.updateProfile({ addresses: updatedAddresses });
            toast.success(t('address.defaultUpdated'));
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(err.response?.data?.message || t('address.defaultUpdateFailed'));
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-white pb-24 font-sans">
            <div className="sticky top-0 z-30 bg-white px-4 pt-5 pb-4 border-b border-slate-100 mb-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="flex items-center justify-center p-1 -ml-1"
                    >
                        <ChevronLeft size={24} className="text-[#1A4516]" />
                    </button>
                    <h1 className="text-[19px] font-bold text-[#1A4516] tracking-tight">{t('address.savedTitle')}</h1>
                </div>
                <button
                    onClick={openAddModal}
                    className="text-[#1A4516] font-bold text-[15px]"
                >
                    + {t("address.addNewShort")}
                </button>
            </div>

            <div className="max-w-2xl mx-auto px-4 pt-1 relative z-20 space-y-4">

                {/* Address List */}
                <div className="space-y-4">
                    {loading ? (
                        <div className="bg-white rounded-xl p-6 border border-slate-200 text-center">
                            <p className="text-slate-500 font-medium">{t('address.loading')}</p>
                        </div>
                    ) : addresses.length === 0 ? (
                        <div className="bg-white rounded-xl p-6 border border-slate-200 text-center">
                            <MapPin size={30} className="mx-auto text-slate-300 mb-3" />
                            <p className="text-slate-700 font-semibold mb-1">{t('address.emptyTitle')}</p>
                            <p className="text-slate-500 text-sm">{t('address.emptyBody')}</p>
                        </div>
                    ) : addresses.map((addr) => (
                        <div key={addr.id} className="bg-white rounded-xl p-4 border border-slate-200 relative overflow-hidden">
                            {addr.isDefault && (
                                <div className="absolute top-0 right-0 bg-[#1A4516] text-white text-[10px] font-semibold px-2.5 py-1 rounded-bl-lg uppercase tracking-wide">
                                    {t('address.default')}
                                </div>
                            )}

                            <div className="flex items-start gap-3">
                                <div className="h-10 w-10 rounded-lg bg-[#F5FBF5] flex items-center justify-center text-[#1A4516] flex-shrink-0">
                                    {addr.type === 'Home' ? <Home size={18} /> : addr.type === 'Work' ? <Briefcase size={18} /> : <MapPin size={18} />}
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2 mb-0.5">
                                        <h3 className="text-[15px] font-bold text-[#1A4516]">{translateAddressLabel(t, addr.type)}</h3>
                                    </div>
                                    <p className="text-[#1A4516] font-bold text-[15px] mb-1">{addr.name}</p>
                                    <p className="text-[#1A4516]/80 text-[14px] leading-relaxed mb-0.5">{localizeAddressText(addr.address)}</p>
                                    <p className="text-[#1A4516]/80 text-[14px] mb-2">{localizeAddressText([addr.city, addr.state, addr.pincode].filter(Boolean).join(', '))}</p>
                                    <p className="text-[#1A4516] font-medium text-[13px]">{t('address.phoneLabel', { phone: addr.phone })}</p>
                                </div>
                            </div>

                            <div className="mt-4 flex items-center gap-2 pt-3 border-t border-slate-100">
                                {!addr.isDefault && (
                                    <button
                                        onClick={() => handleMakeDefault(addr)}
                                        className="flex-1 bg-white border border-[#1A4516] text-[#1A4516] py-2 rounded-lg text-[13px] font-semibold hover:bg-[#F5FBF5] transition-colors"
                                    >
                                        {t('address.setDefault')}
                                    </button>
                                )}
                                <button
                                    onClick={() => handleEdit(addr)}
                                    className="flex-1 bg-[#F5FBF5] text-[#1A4516] py-2 rounded-lg text-[13px] font-semibold hover:bg-[#e6f4e6] transition-colors"
                                >
                                    {t('common.edit')}
                                </button>
                                <button
                                    onClick={() => {
                                        if (window.confirm(t('address.deleteConfirmShort'))) {
                                            handleDelete(addr);
                                        }
                                    }}
                                    className="w-10 h-[38px] flex items-center justify-center bg-red-50 text-red-600 rounded-lg hover:bg-red-100 transition-colors"
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Add Address Modal */}
            <Dialog open={isAddOpen} onOpenChange={(open) => !open ? handleCloseAddModal() : setIsAddOpen(true)}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>{t('address.addNew')}</DialogTitle>
                        <DialogDescription>
                            {t('address.enterDetails')}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label>{t('address.type')}</Label>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" className={`flex-1 ${addForm.type === 'home' ? 'border-[#1A4516] text-[#1A4516] bg-[#F5FBF5]' : ''}`} onClick={() => setAddForm(f => ({ ...f, type: 'home' }))}>{t('address.labels.home')}</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${addForm.type === 'work' ? 'border-[#1A4516] text-[#1A4516] bg-[#F5FBF5]' : ''}`} onClick={() => setAddForm(f => ({ ...f, type: 'work' }))}>{t('address.labels.work')}</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${addForm.type === 'other' ? 'border-[#1A4516] text-[#1A4516] bg-[#F5FBF5]' : ''}`} onClick={() => setAddForm(f => ({ ...f, type: 'other' }))}>{t('address.labels.other')}</Button>
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="name">{t('auth.fullName')}</Label>
                            <Input id="name" placeholder={t('address.namePh')} maxLength={50} value={addForm.name} onChange={e => setAddForm(f => ({ ...f, name: e.target.value.replace(/[^A-Za-z\s]/g, '') }))} />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="phone">{t('profile.phoneNumber')}</Label>
                            <Input id="phone" placeholder="9876543210" value={addForm.phone} onChange={e => {
                                let val = e.target.value.replace(/\D/g, '');
                                if (val.startsWith('91') && val.length > 10) val = val.substring(2);
                                setAddForm(f => ({ ...f, phone: val.substring(0, 10) }));
                            }} />
                        </div>
                        
                        <div className="grid gap-2">
                            <div className="flex items-center justify-between">
                                <Label htmlFor="address">{t('address.address')}</Label>
                                <div className="flex gap-2">
                                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs text-[#1A4516] border-[#1A4516] bg-[#F5FBF5]" onClick={() => handleDetectLocation(false)}>
                                        <Crosshair size={12} className="mr-1" /> {t('address.detect')}
                                    </Button>
                                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs text-[#1A4516] border-[#1A4516] bg-[#F5FBF5]" onClick={() => { setMapPickerTarget('add'); setIsMapPickerOpen(true); }}>
                                        <MapPin size={12} className="mr-1" /> {t('address.map')}
                                    </Button>
                                </div>
                            </div>
                            <PlacesAutocompleteInput 
                                isLoaded={isLoaded}
                                id="address" 
                                placeholder={t('address.flatPh')} 
                                maxLength={200} 
                                value={addForm.address} 
                                onChange={e => setAddForm(f => ({ ...f, address: e.target.value }))}
                                onPlaceSelected={handleAddPlaceChanged}
                            />
                            {addForm.location && (
                                <p className="text-xs text-slate-500 mt-1">
                                    Coordinates: {addForm.location.lat.toFixed(6)}, {addForm.location.lng.toFixed(6)}
                                </p>
                            )}
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="landmark">{t('address.landmarkOptional')}</Label>
                            <Input
                                id="landmark"
                                placeholder={t('address.landmarkPlaceholder')}
                                value={addForm.landmark}
                                onChange={e => setAddForm(f => ({ ...f, landmark: e.target.value }))}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="city">{t('address.city')}</Label>
                                <Input id="city" placeholder={t('address.cityPh')} maxLength={50} value={addForm.city} onChange={e => setAddForm(f => ({ ...f, city: e.target.value.replace(/[^A-Za-z\s]/g, '') }))} />
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="state">{t('address.state')}</Label>
                                <Input id="state" placeholder={t('address.statePh')} maxLength={50} value={addForm.state} onChange={e => setAddForm(f => ({ ...f, state: e.target.value.replace(/[^A-Za-z\s]/g, '') }))} />
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="pincode">{t('address.pincode')}</Label>
                            <Input id="pincode" placeholder="110075" maxLength={6} value={addForm.pincode} onChange={e => setAddForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, '') }))} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={handleCloseAddModal} disabled={saving}>{t('common.cancel')}</Button>
                        <Button className="bg-[#1A4516] hover:bg-[#0a3000] text-white" onClick={handleSaveNewAddress} disabled={saving}>{saving ? t('common.saving') : t('address.save')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Edit Address Modal */}
            <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>{t('address.edit')}</DialogTitle>
                        <DialogDescription>
                            {t('address.updateDetails')}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label>{t('address.type')}</Label>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" className={`flex-1 ${editForm.type === 'home' ? 'border-[#1A4516] text-[#1A4516] bg-[#F5FBF5]' : ''}`} onClick={() => setEditForm(f => ({ ...f, type: 'home' }))}>{t('address.labels.home')}</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${editForm.type === 'work' ? 'border-[#1A4516] text-[#1A4516] bg-[#F5FBF5]' : ''}`} onClick={() => setEditForm(f => ({ ...f, type: 'work' }))}>{t('address.labels.work')}</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${editForm.type === 'other' ? 'border-[#1A4516] text-[#1A4516] bg-[#F5FBF5]' : ''}`} onClick={() => setEditForm(f => ({ ...f, type: 'other' }))}>{t('address.labels.other')}</Button>
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-name">{t('auth.fullName')}</Label>
                            <Input id="edit-name" maxLength={50} value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value.replace(/[^A-Za-z\s]/g, '') }))} />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-phone">{t('profile.phoneNumber')}</Label>
                            <Input id="edit-phone" value={editForm.phone} onChange={e => {
                                let val = e.target.value.replace(/\D/g, '');
                                if (val.startsWith('91') && val.length > 10) val = val.substring(2);
                                setEditForm(f => ({ ...f, phone: val.substring(0, 10) }));
                            }} />
                        </div>
                        
                        <div className="grid gap-2">
                            <div className="flex items-center justify-between">
                                <Label htmlFor="edit-address">{t('address.address')}</Label>
                                <div className="flex gap-2">
                                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs text-[#1A4516] border-[#1A4516] bg-[#F5FBF5]" onClick={() => handleDetectLocation(true)}>
                                        <Crosshair size={12} className="mr-1" /> {t('address.detect')}
                                    </Button>
                                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs text-[#1A4516] border-[#1A4516] bg-[#F5FBF5]" onClick={() => { setMapPickerTarget('edit'); setIsMapPickerOpen(true); }}>
                                        <MapPin size={12} className="mr-1" /> {t('address.map')}
                                    </Button>
                                </div>
                            </div>
                            <PlacesAutocompleteInput 
                                isLoaded={isLoaded}
                                id="edit-address"
                                maxLength={200} 
                                value={editForm.address} 
                                onChange={e => setEditForm(f => ({ ...f, address: e.target.value }))}
                                onPlaceSelected={handleEditPlaceChanged}
                            />
                            {editForm.location && (
                                <p className="text-xs text-slate-500 mt-1">
                                    Coordinates: {editForm.location.lat.toFixed(6)}, {editForm.location.lng.toFixed(6)}
                                </p>
                            )}
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-landmark">{t('address.landmarkOptional')}</Label>
                            <Input
                                id="edit-landmark"
                                placeholder={t('address.landmarkPlaceholder')}
                                value={editForm.landmark}
                                onChange={e => setEditForm(f => ({ ...f, landmark: e.target.value }))}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="edit-city">{t('address.city')}</Label>
                                <Input id="edit-city" placeholder={t('address.cityPh')} maxLength={50} value={editForm.city} onChange={e => setEditForm(f => ({ ...f, city: e.target.value.replace(/[^A-Za-z\s]/g, '') }))} />
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="edit-state">{t('address.state')}</Label>
                                <Input id="edit-state" placeholder={t('address.statePh')} maxLength={50} value={editForm.state} onChange={e => setEditForm(f => ({ ...f, state: e.target.value.replace(/[^A-Za-z\s]/g, '') }))} />
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-pincode">{t('address.pincode')}</Label>
                            <Input id="edit-pincode" placeholder="110075" maxLength={6} value={editForm.pincode} onChange={e => setEditForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, '') }))} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsEditOpen(false)} disabled={updating}>{t('common.cancel')}</Button>
                        <Button className="bg-[#1A4516] hover:bg-[#0a3000] text-white" onClick={handleUpdateAddress} disabled={updating}>{updating ? t('address.updating') : t('address.update')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete Confirmation Modal */}
            <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle className="text-red-600">{t('address.deleteTitle')}</DialogTitle>
                        <DialogDescription>
                            {t('address.deleteConfirm')}
                        </DialogDescription>
                    </DialogHeader>

                    {selectedAddress && (
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 my-2">
                            <div className="flex items-center gap-2 mb-1">
                                <span className="font-bold text-slate-800">{selectedAddress.type}</span>
                            </div>
                            <p className="text-slate-600 text-sm">{selectedAddress.address}</p>
                        </div>
                    )}

                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button variant="outline" onClick={() => setIsDeleteOpen(false)} disabled={deleting}>{t('common.cancel')}</Button>
                        <Button variant="destructive" className="bg-red-500 hover:bg-red-600" onClick={handleConfirmDelete} disabled={deleting}>{deleting ? t('address.deleting') : t('common.delete')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default AddressesPage;

